'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { artifactNameFromReference } = require('./verify-updater-artifact-names');

// electron-updater's NsisUpdater picks the first .exe whose URL contains
// process.arch (x64 or arm64), so one merged latest.yml can serve both Windows
// architectures. The x64 installer stays the base feed: its path/sha512/release
// metadata remain the top-level values legacy clients fall back to.
const WINDOWS_INSTALLER_PATTERNS = {
  x64: /^Jiran-Setup-.+-x64\.exe$/,
  arm64: /^Jiran-Setup-.+-arm64\.exe$/
};

function stripYamlQuotes(value) {
  const trimmed = String(value || '').trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function parseFileEntries(fileLines, label) {
  const entries = [];
  let current = null;
  for (const line of fileLines) {
    if (!line.trim()) continue;
    const urlMatch = /^\s*-\s*url:\s*(.+?)\s*$/.exec(line);
    if (urlMatch) {
      current = { url: artifactNameFromReference(urlMatch[1]), sha512: '' };
      entries.push(current);
      continue;
    }
    if (/^\s*-\s*url:\s*$/.test(line)) {
      throw new Error(`${label} has an empty files url`);
    }
    const sha512Match = /^\s+sha512:\s*(.*?)\s*$/.exec(line);
    if (sha512Match && current) {
      if (current.sha512) throw new Error(`${label} file ${current.url} has duplicate sha512 entries`);
      current.sha512 = stripYamlQuotes(sha512Match[1]);
      continue;
    }
    if (/^\s*-\s+\S/.test(line)) {
      throw new Error(`${label} has a files entry that does not start with url`);
    }
  }
  if (entries.length === 0) throw new Error(`${label} has no updater file entries`);
  for (const entry of entries) {
    if (!entry.url) throw new Error(`${label} has a files entry with an empty url`);
    if (!entry.sha512) throw new Error(`${label} file ${entry.url} has no sha512`);
  }
  return entries;
}

function parseWinUpdaterMetadata(contents, label = 'metadata') {
  const lines = String(contents || '').replace(/\r\n/g, '\n').split('\n');
  const versionLines = lines.filter((line) => /^version:\s*\S/.test(line));
  if (versionLines.length === 0) throw new Error(`${label} has no top-level version`);
  if (versionLines.length > 1) throw new Error(`${label} must have exactly one top-level version`);

  const filesIndex = lines.findIndex((line) => /^files:\s*$/.test(line));
  if (filesIndex < 0) throw new Error(`${label} has no top-level files list`);

  let filesEnd = filesIndex + 1;
  while (filesEnd < lines.length && (lines[filesEnd] === '' || /^\s/.test(lines[filesEnd]))) {
    filesEnd += 1;
  }
  const fileLines = lines.slice(filesIndex + 1, filesEnd);
  while (fileLines.length > 0 && fileLines[0] === '') fileLines.shift();
  while (fileLines.length > 0 && fileLines[fileLines.length - 1] === '') fileLines.pop();
  if (fileLines.length === 0) throw new Error(`${label} has no updater file entries`);

  const files = parseFileEntries(fileLines, label);
  const fileNames = files.map((entry) => entry.url);
  if (new Set(fileNames).size !== fileNames.length) {
    throw new Error(`${label} contains duplicate updater file entries`);
  }

  const pathLines = lines.filter((line) => /^path:\s*\S/.test(line));
  if (pathLines.length !== 1) {
    throw new Error(`${label} must have exactly one top-level path`);
  }
  const pathName = artifactNameFromReference(pathLines[0].replace(/^path:\s*/, ''));

  const sha512Lines = lines.filter((line) => /^sha512:\s*\S/.test(line));
  if (sha512Lines.length !== 1) {
    throw new Error(`${label} must have exactly one top-level sha512`);
  }
  const sha512 = stripYamlQuotes(sha512Lines[0].replace(/^sha512:\s*/, ''));

  return {
    label,
    lines,
    version: stripYamlQuotes(versionLines[0].replace(/^version:\s*/, '')),
    filesIndex,
    filesEnd,
    fileLines,
    files,
    fileNames,
    pathName,
    sha512
  };
}

function assertWinArchitecture(metadata, arch) {
  const pattern = WINDOWS_INSTALLER_PATTERNS[arch];
  for (const { url } of metadata.files) {
    if (!pattern.test(url)) {
      throw new Error(
        `${metadata.label} references ${url}, expected only Jiran-Setup-<version>-${arch}.exe NSIS installers`
      );
    }
  }
  if (metadata.files.length !== 1) {
    throw new Error(
      `${metadata.label} must have exactly one Jiran-Setup-<version>-${arch}.exe installer entry, found ${metadata.files.length}`
    );
  }
  if (!pattern.test(metadata.pathName)) {
    throw new Error(
      `${metadata.label} path ${metadata.pathName} is not a Jiran-Setup-<version>-${arch}.exe NSIS installer`
    );
  }
  if (!metadata.fileNames.includes(metadata.pathName)) {
    throw new Error(`${metadata.label} path ${metadata.pathName} is not present in its files list`);
  }
  if (metadata.pathName !== metadata.fileNames[0]) {
    throw new Error(`${metadata.label} path ${metadata.pathName} does not match its first files entry ${metadata.fileNames[0]}`);
  }
  const primary = metadata.files[0];
  if (metadata.sha512 !== primary.sha512) {
    throw new Error(`${metadata.label} top-level sha512 does not match ${metadata.pathName}`);
  }
}

function mergeWinUpdaterMetadata(x64Contents, arm64Contents) {
  const x64 = parseWinUpdaterMetadata(x64Contents, 'x64 metadata');
  const arm64 = parseWinUpdaterMetadata(arm64Contents, 'arm64 metadata');
  assertWinArchitecture(x64, 'x64');
  assertWinArchitecture(arm64, 'arm64');
  if (x64.version !== arm64.version) {
    throw new Error(`windows updater versions differ: x64=${x64.version}, arm64=${arm64.version}`);
  }

  const allNames = [...x64.fileNames, ...arm64.fileNames];
  if (new Set(allNames).size !== allNames.length) {
    throw new Error('windows updater metadata contains duplicate artifact names across architectures');
  }

  // Keep x64 as the base so path/sha512/releaseDate/releaseNotes stay valid for
  // existing Intel/AMD installs and legacy clients. New arm64 clients pick the
  // arm64 installer from the architecture-filtered files list.
  const mergedLines = [
    ...x64.lines.slice(0, x64.filesIndex + 1),
    ...x64.fileLines,
    ...arm64.fileLines,
    ...x64.lines.slice(x64.filesEnd)
  ];
  return mergedLines.join('\n').replace(/\n*$/, '\n');
}

function mergeWinUpdaterMetadataFiles(outputPath, x64Path, arm64Path) {
  const merged = mergeWinUpdaterMetadata(
    fs.readFileSync(x64Path, 'utf8'),
    fs.readFileSync(arm64Path, 'utf8')
  );
  fs.writeFileSync(outputPath, merged);
  return outputPath;
}

if (require.main === module) {
  const [outputArg, x64Arg, arm64Arg] = process.argv.slice(2);
  if (!outputArg || !x64Arg || !arm64Arg) {
    console.error('Usage: node scripts/merge-win-updater-metadata.js <output> <x64-yml> <arm64-yml>');
    process.exitCode = 1;
  } else {
    try {
      const outputPath = path.resolve(outputArg);
      mergeWinUpdaterMetadataFiles(outputPath, path.resolve(x64Arg), path.resolve(arm64Arg));
      console.log(`Merged Windows updater metadata into ${outputPath}`);
    } catch (error) {
      console.error(error.message || String(error));
      process.exitCode = 1;
    }
  }
}

module.exports = {
  mergeWinUpdaterMetadata,
  mergeWinUpdaterMetadataFiles,
  parseWinUpdaterMetadata
};
