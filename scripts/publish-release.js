'use strict';

// Each invocation holds the same Actions concurrency group, including finalization.
// Keep the tag's public assets as the source of truth across runs and attempts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const {
  DEFAULT_TEMPLATE, PARTIAL_MARKER, RELEASE_ARTIFACTS, artifactFile, readReleaseNotes, renderReleaseBody
} = require('./generate-release-notes');
const { verifyReleaseVersion } = require('./verify-release-version');
const { compareProjectVersions, parseProjectTag } = require('../src/shared/versioning');

function platformFiles(platform, version) {
  const names = RELEASE_ARTIFACTS.filter(row => row.platform === platform).map(row => artifactFile(row, version));
  if (!names.length) throw new Error(`Unknown platform: ${platform}`);
  if (platform.startsWith('mac-')) names.push(names[0].replace(/\.dmg$/, '.zip'));
  return names;
}

function uploaded(asset) {
  return asset?.state === 'uploaded' && asset.size > 0 && /^sha256:[a-f0-9]{64}$/.test(asset.digest);
}

function requireFiles(dir, names) {
  for (const name of names) {
    const stat = fs.lstatSync(path.join(dir, name));
    if (!stat.isFile() || !stat.size) throw new Error(`Invalid release file: ${name}`);
  }
}

async function hash(file, algorithm = 'sha256') {
  const digest = crypto.createHash(algorithm);
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return algorithm === 'sha512' ? digest.digest('base64') : 'sha256:' + digest.digest('hex');
}

function github(repository, token) {
  const base = `https://api.github.com/repos/${repository}`;
  async function request(url, options = {}, optional = false) {
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options.headers }
    });
    if (response.status === 404 && optional) return null;
    if (!response.ok) {
      const error = new Error(`${url}: HTTP ${response.status} ${await response.text()}`);
      error.status = response.status;
      throw error;
    }
    return response;
  }
  async function api(endpoint, method = 'GET', data, optional = false) {
    const response = await request(base + endpoint, {
      method, body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' }
    }, optional);
    return response && response.status !== 204 ? response.json() : null;
  }
  return {
    revision: async tag => (await api('/commits/' + encodeURIComponent('refs/tags/' + tag))).sha,
    find: tag => api('/releases/tags/' + tag, 'GET', undefined, true),
    latest: () => api('/releases/latest', 'GET', undefined, true),
    async create(data) {
      try {
        return await api('/releases', 'POST', data);
      } catch (error) {
        // A stale tag lookup can miss a just-created release. Never retry POST.
        if (error.status !== 422) throw error;
        const existing = await this.find(data.tag_name);
        if (!existing) throw error;
        return existing;
      }
    },
    edit: (id, data) => api('/releases/' + id, 'PATCH', data),
    removeStarter: id => api('/releases/assets/' + id, 'DELETE'),
    async upload(id, file) {
      const url = `https://uploads.github.com/repos/${repository}/releases/${id}/assets?name=${encodeURIComponent(path.basename(file))}`;
      const response = await request(url, {
        method: 'POST', body: await fs.openAsBlob(file, { type: 'application/octet-stream' })
      });
      return response.json();
    },
    async download(asset, file) {
      const response = await request(base + '/releases/assets/' + asset.id, {
        headers: { Accept: 'application/octet-stream' }
      });
      await pipeline(response.body, fs.createWriteStream(file));
      if (await hash(file) !== asset.digest) throw new Error(`Download integrity failure: ${asset.name}`);
    }
  };
}

// Never clobber downloads. A failed GitHub upload may leave an empty starter
// reserving a filename. Only that placeholder is safe to remove.
async function append(api, release, dir, names) {
  for (const name of names) {
    const asset = release.assets.find(item => item.name === name);
    if (uploaded(asset)) continue;
    if (asset?.state === 'starter' && asset.size === 0) await api.removeStarter(asset.id);
    else if (asset) throw new Error(`Unexpected asset state: ${name}`);
    const file = path.join(dir, name);
    const result = await api.upload(release.id, file);
    if (!uploaded(result) || result.name !== name || result.digest !== await hash(file)) {
      throw new Error(`Upload integrity failure: ${name}`);
    }
  }
}

function inventory(release, required) {
  const assets = new Map(release.assets.filter(uploaded).map(asset => [asset.name, asset]));
  for (const name of required) {
    if (!assets.has(name)) throw new Error(`Missing uploaded asset: ${name}`);
  }
  return assets;
}

// electron-builder appends the compressed map and its big-endian size.
async function appImageBlockMapSize(local, size) {
  const handle = await fs.promises.open(local);
  try {
    const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, size - 4);
    const length = buffer.readUInt32BE();
    if (!length || length >= size - 4) throw new Error('Invalid embedded AppImage blockmap');
    return length;
  } finally {
    await handle.close();
  }
}

// Signing and archive timestamps can differ on a full rebuild. Retain the first
// verified bytes, even when dispatch promotes a previous preview. Never pair an
// installer with a later build's hash or differential map.
async function prepareUpdates(api, assets, dir, version) {
  const yaml = require('js-yaml');
  // Each Windows build job generates its own latest.yml; the release feed lists
  // both NSIS installers (x64 first, then arm64) while the portables stay
  // download-only assets. Derive the installers from the platform groups rather
  // than fixed indexes so row ordering in RELEASE_ARTIFACTS cannot change the
  // primary fallback or the required set.
  const windowsInstallers = ['windows', 'windows-arm64']
    .map(platform => platformFiles(platform, version)[0]);
  const feeds = {
    'latest.yml': [...platformFiles('windows', version), ...platformFiles('windows-arm64', version)],
    'latest-linux.yml': platformFiles('linux', version),
    'latest-mac.yml': [...platformFiles('mac-arm64', version), ...platformFiles('mac-x64', version)]
  };
  const maps = [];
  for (const [feed, names] of Object.entries(feeds)) {
    const file = path.join(dir, feed);
    requireFiles(dir, [feed, ...names]);
    const published = assets.get(feed);
    if (published) await api.download(published, file);
    const doc = yaml.load(fs.readFileSync(file, 'utf8'), { schema: yaml.JSON_SCHEMA });
    const required = feed === 'latest-mac.yml' ? names
      : feed === 'latest.yml' ? windowsInstallers
      : [names[0]];
    const urls = doc.files.map(row => row.url);
    const primary = feed === 'latest-mac.yml' ? names[1]
      : feed === 'latest.yml' ? windowsInstallers[0]
      : names[0];
    if (doc.version !== version || doc.path !== primary || new Set(urls).size !== urls.length
        || urls.some(name => !names.includes(name)) || required.some(name => !urls.includes(name))
        || (feed === 'latest.yml' && urls.length !== required.length)) {
      throw new Error(`Invalid updater matrix: ${feed}`);
    }
    let changed = false;
    for (const name of names) {
      const local = path.join(dir, name);
      const asset = assets.get(name);
      const map = name + '.blockmap';
      const hasMap = fs.existsSync(path.join(dir, map));
      if (!hasMap && (feed === 'latest-mac.yml' || (feed === 'latest.yml' && required.includes(name)))) {
        throw new Error(`Missing blockmap: ${map}`);
      }
      if (hasMap) maps.push(map);
      const row = doc.files.find(entry => entry.url === name);
      if (!row && !hasMap) continue;
      const rebuilt = await hash(local) !== asset.digest;
      if (rebuilt) await api.download(asset, local);
      const sha512 = await hash(local, 'sha512');
      // Notarization staples the DMG after electron-builder wrote its blockmap.
      const stapled = name.endsWith('.dmg') && row.sha512 !== sha512;
      if (hasMap && assets.has(map)) {
        // A previous finalization may have stopped between the maps and YAML.
        // Keep its original compressed bytes across runner/zlib changes.
        await api.download(assets.get(map), local + '.blockmap');
      } else if (hasMap && (rebuilt || stapled)) {
        const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');
        await buildBlockMap(local, 'gzip', local + '.blockmap');
      }
      if (!row) continue;
      if (!published && (rebuilt || stapled)) {
        Object.assign(row, { sha512, size: asset.size });
        if (name.endsWith('.AppImage') && row.blockMapSize) {
          row.blockMapSize = await appImageBlockMapSize(local, asset.size);
        }
        if (name === doc.path) doc.sha512 = sha512;
        changed = true;
      }
      if (row.sha512 !== sha512 || (row.size != null && row.size !== asset.size) || (doc.path === name && doc.sha512 !== sha512)) {
        throw new Error(`Stale updater hashes: ${name}`);
      }
    }
    if (changed) fs.writeFileSync(file, yaml.dump(doc, { lineWidth: -1 }));
  }
  requireFiles(dir, maps);
  return [...maps, ...Object.keys(feeds)];
}

async function publish({ api, repository, version, revision, platform, dir, template, notes, releaseType = 'prerelease' }) {
  const tag = 'v' + version;
  if (await api.revision(tag) !== revision) throw new Error(`Tag moved: ${tag}`);

  const render = (available, partial) => renderReleaseBody(template, {
    repository, version, notes, releaseType, available, partial
  });
  let release = await api.find(tag);
  if (platform !== 'finalize') {
    const names = platformFiles(platform, version);
    requireFiles(dir, names);
    if (!release) {
      release = await api.create({
        tag_name: tag, target_commitish: revision, name: 'Jiran ' + tag,
        prerelease: true, make_latest: 'false', body: render(new Set(), true)
      });
    }
    // Old releases and both completed channels are terminal for platform jobs.
    if (!release.prerelease || !release.body?.includes(PARTIAL_MARKER)) return false;
    await append(api, release, dir, names);
    release = await api.find(tag);
    const assets = inventory(release, names);
    if (release.prerelease && release.body?.includes(PARTIAL_MARKER)) {
      await api.edit(release.id, { body: render(assets, true), make_latest: 'false' });
    }
    return false;
  }

  if (!release) throw new Error('Cannot finalize a missing release');
  const platforms = new Set(RELEASE_ARTIFACTS.map(row => row.platform));
  const names = [...platforms].flatMap(key => platformFiles(key, version));
  const assets = inventory(release, names);
  const updates = await prepareUpdates(api, assets, dir, version);
  await append(api, release, dir, updates);
  release = await api.find(tag);
  const complete = inventory(release, [...names, ...updates]);
  for (const name of names) {
    if (complete.get(name).digest !== assets.get(name).digest) throw new Error(`Asset changed: ${name}`);
  }
  for (const name of updates) {
    if (complete.get(name).digest !== await hash(path.join(dir, name))) {
      throw new Error(`Updater integrity failure: ${name}`);
    }
  }
  if (await api.revision(tag) !== revision) throw new Error(`Tag moved: ${tag}`);
  const formal = releaseType === 'release';
  if (formal) {
    const latest = await api.latest();
    if (latest && compareProjectVersions(parseProjectTag(latest.tag_name), version) === 1) {
      throw new Error('Cannot move Latest backwards');
    }
  }
  if (release.prerelease && (formal || release.body?.includes(PARTIAL_MARKER))) {
    await api.edit(release.id, {
      body: render(complete, false), prerelease: !formal, make_latest: String(formal)
    });
  }
  return formal;
}

async function main() {
  const { GITHUB_REPOSITORY: repository, GH_TOKEN: token, RELEASE_TAG: tag, RELEASE_TYPE: releaseType } = process.env;
  const version = verifyReleaseVersion(tag);
  if (!repository || !token || tag !== 'v' + version) throw new Error('Missing release environment');
  const latest = await publish({
    api: github(repository, token), repository, version, releaseType,
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    platform: process.argv[2], dir: 'artifacts',
    template: fs.readFileSync(DEFAULT_TEMPLATE, 'utf8'), notes: readReleaseNotes(version)
  });
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `latest=${latest}\n`);
}

if (require.main === module) main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

module.exports = { github, platformFiles, publish };
