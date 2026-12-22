'use strict';

const fs = require('node:fs');
const path = require('node:path');

function stripYamlQuotes(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function artifactNameFromReference(value) {
  const reference = stripYamlQuotes(value);
  let pathname = reference;
  try {
    pathname = new URL(reference, 'https://release.invalid/').pathname;
  } catch (_) {}
  try {
    pathname = decodeURIComponent(pathname);
  } catch (_) {}
  return path.posix.basename(pathname);
}

function referencedArtifactNames(contents) {
  const names = new Set();
  const referencePattern = /^\s*(?:-\s*)?(?:url|path):\s*(.+?)\s*$/gm;
  for (const match of contents.matchAll(referencePattern)) {
    const name = artifactNameFromReference(match[1]);
    if (name) names.add(name);
  }
  return [...names];
}

function topLevelPathName(contents) {
  const match = String(contents).match(/^path:\s*(.+?)\s*$/m);
  return match ? artifactNameFromReference(match[1]) : '';
}

/**
 * AppImage is the only Linux target electron-updater can install in place, so
 * `latest-linux.yml` must point `path:` at the AppImage and list it in `files:`.
 *
 * This is not theoretical: a feed containing only the `.deb` was produced by a
 * real build, which silently leaves every AppImage install unable to
 * auto-update (AppImageUpdater finds no matching file and the download throws).
 * Listing the deb in `files:` as well is fine and expected.
 */
function verifyLinuxAppImageUpdaterFeed(distDir) {
  const feedPath = path.join(distDir, 'latest-linux.yml');
  if (!fs.existsSync(feedPath)) return { skipped: true };
  const contents = fs.readFileSync(feedPath, 'utf8');

  const primary = topLevelPathName(contents);
  if (!primary) {
    throw new Error('latest-linux.yml has no top-level path entry');
  }
  if (!primary.endsWith('.AppImage')) {
    throw new Error(
      `latest-linux.yml path is ${primary}; AppImage installs need path to be the .AppImage so electron-updater can find the download`
    );
  }

  const names = referencedArtifactNames(contents);
  if (!names.includes(primary)) {
    throw new Error(`latest-linux.yml path ${primary} is not listed in its files list`);
  }
  const appImages = names.filter((name) => name.endsWith('.AppImage'));
  if (appImages.length === 0) {
    throw new Error('latest-linux.yml does not list any AppImage artifact');
  }
  for (const name of appImages) {
    if (!fs.existsSync(path.join(distDir, name))) {
      throw new Error(`latest-linux.yml references a missing AppImage: ${name}`);
    }
  }
  return { primary, appImages };
}

const WINDOWS_ARCH_SUFFIX_RE = /-(?:x64|arm64|ia32|armv7l|arm|ppc64le|s390x|loong64)\.exe$/i;
const WINDOWS_LEGACY_INSTALLER_RE = /^Jiran-Setup-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?\.exe$/;

/**
 * Identify the target architecture encoded in a Windows NSIS installer name.
 * Releases before multi-arch Windows used the bare `Jiran-Setup-<version>.exe`
 * name and were x64 only, so that legacy shape still maps to x64.
 */
function windowsInstallerArchitecture(name) {
  if (/^Jiran-Setup-.+-x64\.exe$/.test(name)) return 'x64';
  if (/^Jiran-Setup-.+-arm64\.exe$/.test(name)) return 'arm64';
  if (WINDOWS_ARCH_SUFFIX_RE.test(name)) return null;
  return WINDOWS_LEGACY_INSTALLER_RE.test(name) ? 'x64' : null;
}

/**
 * Windows NSIS installs need a usable `latest.yml`. The merged multi-architecture
 * feed keeps `path`/`sha512` on the x64 installer while `files:` lists the x64
 * installer first and the arm64 installer second; electron-updater's NsisUpdater
 * picks the `.exe` whose URL matches `process.arch`. A single-architecture feed
 * (including pre-1.13 bare `Jiran-Setup-<version>.exe` releases) stays valid
 * unless the caller explicitly requires both architectures.
 */
function verifyWindowsUpdaterFeed(distDir, { requireArchitectures = [] } = {}) {
  const feedPath = path.join(distDir, 'latest.yml');
  if (!fs.existsSync(feedPath)) return { skipped: true };
  const contents = fs.readFileSync(feedPath, 'utf8');

  const primary = topLevelPathName(contents);
  if (!primary) {
    throw new Error('latest.yml has no top-level path entry');
  }
  const primaryArch = windowsInstallerArchitecture(primary);
  if (!primaryArch) {
    throw new Error(
      `latest.yml path is ${primary}; Windows installs need path to be a Jiran-Setup NSIS installer (Jiran-Setup-<version>-x64.exe or -arm64.exe)`
    );
  }

  const fileNames = [...contents.matchAll(/^\s*-\s*url:\s*(.+?)\s*$/gm)]
    .map((match) => artifactNameFromReference(match[1]))
    .filter(Boolean);
  if (fileNames.length === 0) {
    throw new Error('latest.yml has no files entries');
  }
  if (!fileNames.includes(primary)) {
    throw new Error(`latest.yml path ${primary} is not listed in its files list`);
  }

  const seenFiles = new Set();
  const installerByArch = new Map();
  const archSuffixedInstallerByArch = new Map();
  for (const name of fileNames) {
    if (seenFiles.has(name)) {
      throw new Error(`latest.yml files list contains duplicate artifact: ${name}`);
    }
    seenFiles.add(name);
    if (!/^Jiran-Setup-.+\.exe$/i.test(name)) continue;
    const arch = windowsInstallerArchitecture(name);
    if (!arch) {
      throw new Error(`latest.yml lists an unsupported Windows NSIS installer: ${name}`);
    }
    if (installerByArch.has(arch)) {
      throw new Error(`latest.yml lists duplicate ${arch} installers: ${installerByArch.get(arch)}, ${name}`);
    }
    installerByArch.set(arch, name);
    if (new RegExp(`^Jiran-Setup-.+-${arch}\\.exe$`).test(name)) {
      archSuffixedInstallerByArch.set(arch, name);
    }
  }

  const required = [...new Set(requireArchitectures)];
  for (const arch of required) {
    if (!['x64', 'arm64'].includes(arch)) {
      throw new Error(`Unsupported required Windows architecture: ${arch}`);
    }
  }
  if (required.length > 0) {
    // A single-architecture requirement still accepts the legacy bare x64 name
    // for pre-1.13 releases. Requiring both architectures is the merged-feed
    // contract, where merge-win-updater-metadata.js must have emitted explicit
    // -x64/-arm64 labels; a legacy primary is not a valid multi-arch feed.
    const multiArch = required.length > 1;
    for (const arch of required) {
      const installer = installerByArch.get(arch);
      if (!installer || (multiArch && !archSuffixedInstallerByArch.has(arch))) {
        throw new Error(
          `latest.yml is missing the required Windows ${arch} installer (Jiran-Setup-<version>-${arch}.exe)`
        );
      }
    }
    if (primaryArch !== 'x64') {
      throw new Error(
        `latest.yml path ${primary} is not the x64 installer; x64 must remain the primary fallback`
      );
    }
  }

  for (const name of referencedArtifactNames(contents)) {
    if (!/\.exe$/i.test(name)) continue;
    if (!fs.existsSync(path.join(distDir, name))) {
      throw new Error(`latest.yml references a missing Windows executable: ${name}`);
    }
    if (!fs.existsSync(path.join(distDir, `${name}.blockmap`))) {
      throw new Error(`latest.yml references a missing blockmap: ${name}.blockmap`);
    }
  }

  return {
    primary,
    primaryArch,
    architectures: [...installerByArch.keys()],
    installers: [...installerByArch.values()]
  };
}

function verifyUpdaterArtifactNames(distDir) {
  const metadataFiles = fs.readdirSync(distDir)
    .filter((name) => /^latest(?:-[^.]+)?\.ya?ml$/.test(name))
    .sort();
  if (metadataFiles.length === 0) {
    throw new Error(`No updater metadata found in ${distDir}`);
  }

  const missing = [];
  for (const metadataFile of metadataFiles) {
    const contents = fs.readFileSync(path.join(distDir, metadataFile), 'utf8');
    const names = referencedArtifactNames(contents);
    if (names.length === 0) {
      throw new Error(`${metadataFile} does not reference any artifacts`);
    }
    for (const name of names) {
      if (!fs.existsSync(path.join(distDir, name))) {
        missing.push(`${metadataFile} -> ${name}`);
      }
    }
  }

  if (missing.length > 0) {
    throw new Error(`Updater metadata references missing artifacts:\n${missing.join('\n')}`);
  }
  return { metadataFiles };
}

function parseCliArgs(argv) {
  let windowsMultiarch = false;
  const positionals = [];
  for (const arg of argv) {
    if (arg === '--windows-multiarch') {
      windowsMultiarch = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }
  return { distDir: path.resolve(positionals[0] || 'dist'), windowsMultiarch };
}

if (require.main === module) {
  try {
    const { distDir, windowsMultiarch } = parseCliArgs(process.argv.slice(2));
    const result = verifyUpdaterArtifactNames(distDir);
    const linux = verifyLinuxAppImageUpdaterFeed(distDir);
    const windows = verifyWindowsUpdaterFeed(
      distDir,
      windowsMultiarch ? { requireArchitectures: ['x64', 'arm64'] } : {}
    );
    console.log(`Verified updater artifact names in ${result.metadataFiles.join(', ')}`);
    if (!linux.skipped) {
      console.log(`Verified latest-linux.yml AppImage feed (path: ${linux.primary})`);
    }
    if (!windows.skipped) {
      console.log(
        `Verified latest.yml Windows feed (path: ${windows.primary}, architectures: ${windows.architectures.join(', ')})`
      );
    }
  } catch (error) {
    console.error(error.message || String(error));
    process.exitCode = 1;
  }
}

module.exports = {
  artifactNameFromReference,
  referencedArtifactNames,
  verifyLinuxAppImageUpdaterFeed,
  verifyUpdaterArtifactNames,
  verifyWindowsUpdaterFeed,
  windowsInstallerArchitecture
};
