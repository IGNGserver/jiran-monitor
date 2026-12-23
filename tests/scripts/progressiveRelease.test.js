'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const yaml = require('js-yaml');
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');
const { github, platformFiles, publish } = require('../../scripts/publish-release');
const { DEFAULT_TEMPLATE, PARTIAL_MARKER, RELEASE_ARTIFACTS } = require('../../scripts/generate-release-notes');

const version = '3.2.1';
const revision = 'a'.repeat(40);
const repository = 'example/jiran';
const platforms = [...new Set(RELEASE_ARTIFACTS.map(row => row.platform))];
const files = platform => platformFiles(platform, version);
const sha512 = bytes => crypto.createHash('sha512').update(bytes).digest('base64');

test('each platform publishes independently under a shared non-evicting lock and gates completion', () => {
  // Each Windows publish job uploads only its own architecture's assets.
  assert.deepEqual(files('windows'), ['Jiran-Setup-3.2.1-x64.exe']);
  assert.deepEqual(files('windows-arm64'), ['Jiran-Setup-3.2.1-arm64.exe']);
  const { jobs, on } = yaml.load(fs.readFileSync('.github/workflows/release.yml', 'utf8'));
  assert.equal(on.workflow_dispatch.inputs.release_type.default, 'prerelease');
  assert.match(JSON.stringify(jobs.android), /apksigner/);
  assert.match(JSON.stringify(jobs.ios_official), /build-ios\.sh/);
  assert.match(JSON.stringify(jobs.ios_self_hosted), /build-ios\.sh/);
  assert.match(JSON.stringify(jobs.version), /refs\/tags\//);
  assert.match(jobs.version.steps.at(-1).run, /git merge-base --is-ancestor HEAD origin\/main/);
  for (const [name, job] of Object.entries(jobs)) {
    if (name === 'version' || name === 'macos_runner' || name === 'ios' || name === 'mac-x64') continue;
    const checkout = job.steps.findIndex(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(job.steps[checkout].with.ref, 'refs/tags/${{ env.RELEASE_TAG }}');
    assert.equal(job.steps[checkout].with['persist-credentials'], false);
    assert.equal(job.steps[checkout + 1].env.EXPECTED_REVISION, '${{ needs.version.outputs.sha }}');
    assert.match(job.steps[checkout + 1].run, /git rev-parse HEAD/);
  }
  const lock = jobs.release.concurrency;
  assert.equal(lock.queue, 'max');
  assert.ok(!lock['cancel-in-progress']);
  for (const name of ['mac-arm64', 'windows', 'windows-arm64', 'linux', 'android', 'hub-image', 'compose-smoke']) {
    const needs = Array.isArray(jobs[name].needs) ? jobs[name].needs : [jobs[name].needs];
    assert.deepEqual(needs, ['version'], `${name} build starts alongside verify; publish still waits for verify`);
  }
  for (const platform of platforms) {
    const key = 'publish-' + platform;
    const job = jobs[key];
    assert.deepEqual(job.concurrency, lock);
    assert.deepEqual(job.needs, ['version', 'verify', ...(platform === 'hub-compose' ? ['hub-image', 'compose-smoke'] : [platform])]);
    assert.ok(jobs.release.needs.includes(key));
    assert.equal(job.env.PLATFORM, platform);
    assert.equal(job.steps.at(-1).run, 'node scripts/publish-release.js "$PLATFORM"');
    const build = platform === 'ios'
      ? jobs.ios_self_hosted
      : platform === 'mac-x64'
        ? jobs['mac-x64-self-hosted']
        : jobs[job.needs[2]];
    const artifact = build.strategy?.matrix.include[0].artifact_name || build.steps.at(-1).with.name;
    assert.equal(artifact, 'jiran-' + platform);
    assert.notEqual(build.permissions?.contents, 'write');
  }
  assert.equal(jobs.macos_runner.needs, 'version');
  assert.deepEqual(jobs.ios_self_hosted.needs, ['version', 'macos_runner']);
  assert.deepEqual(jobs.ios_official.needs, ['version', 'macos_runner', 'ios_self_hosted']);
  assert.deepEqual(jobs.ios.needs, ['version', 'ios_official', 'ios_self_hosted']);
  assert.deepEqual(jobs['mac-x64-self-hosted'].needs, ['version', 'macos_runner']);
  assert.deepEqual(jobs['mac-x64-official'].needs, ['version', 'macos_runner', 'mac-x64-self-hosted']);
  assert.deepEqual(jobs['mac-x64'].needs, ['version', 'mac-x64-self-hosted', 'mac-x64-official']);
  assert.match(jobs['publish-ios'].if, /needs\.ios\.result == 'success'/);
  assert.match(jobs['publish-ios'].if, /!cancelled\(\)/);
  assert.match(jobs['publish-mac-x64'].if, /needs\.mac-x64\.result == 'success'/);
  assert.match(jobs['publish-mac-x64'].if, /!cancelled\(\)/);
  assert.match(jobs.release.if, /needs\.publish-ios\.result == 'success'/);
  assert.match(jobs.release.if, /needs\.publish-mac-x64\.result == 'success'/);
  assert.match(jobs.release.if, /!cancelled\(\)/);
  assert.doesNotMatch(JSON.stringify(jobs['hub-image']), /:latest/);
  const steps = jobs.release.steps;
  const final = steps.findIndex(step => step.run?.includes('publish-release.js finalize'));
  const docker = steps.findIndex(step => step.run?.includes('imagetools create'));
  assert.ok(final > 0 && docker > final);
  assert.equal(steps[docker].if, "steps.complete.outputs.latest == 'true'");
  assert.match(steps[docker].run, /token-monitor-hub:latest.*IMAGE@\$DIGEST/);
  assert.doesNotMatch(JSON.stringify(jobs.release), /release-published|gh api[^\n]*\/dispatches/);
});

// Fake HTTP only. Exercise the real GitHub request bodies, downloads and retries.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-progress-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = name => path.join(dir, name);
  for (const name of platforms.flatMap(files)) fs.writeFileSync(file(name), name);
  const bytes = new Map();
  const state = { release: null, latest: null, fail: null, revision };
  let id = 100;
  const missing = () => new Response(null, { status: 404 });
  t.mock.method(global, 'fetch', async (input, { method, body, headers }) => {
    const url = new URL(input);
    assert.equal(headers.Authorization, 'Bearer offline');
    assert.ok(url.pathname.startsWith('/repos/' + repository + '/'));
    const endpoint = url.pathname.slice(('/repos/' + repository).length);
    if (endpoint.startsWith('/commits/')) return Response.json({ sha: state.revision });
    if (endpoint === '/releases/latest') return state.latest ? Response.json(state.latest) : missing();
    if (endpoint === '/releases/tags/v' + version) {
      if (state.stale) {
        state.stale = false;
        return missing();
      }
      return state.release ? Response.json(state.release) : missing();
    }
    if (endpoint === '/releases' && method === 'POST') {
      if (state.release) return new Response(null, { status: 422 });
      state.release = { ...JSON.parse(body), id: 42, assets: [] };
      assert.equal(state.release.prerelease, true);
      assert.equal(state.release.make_latest, 'false');
      assert.ok(state.release.body.includes(PARTIAL_MARKER));
      return Response.json(state.release);
    }
    const release = state.release;
    if (endpoint === '/releases/42' && method === 'PATCH') {
      Object.assign(release, JSON.parse(body));
      for (const [, name] of release.body.matchAll(/releases\/download\/v3\.2\.1\/([^)]+)/g)) {
        assert.ok(bytes.has(name), 'dead link: ' + name);
      }
      return Response.json(release);
    }
    if (endpoint === '/releases/42/assets' && method === 'POST') {
      assert.equal(url.host, 'uploads.github.com');
      const name = url.searchParams.get('name');
      assert.ok(!release.assets.some(item => item.name === name), 'duplicate upload: ' + name);
      const asset = { id: ++id, name, size: 0, state: 'starter' };
      release.assets.push(asset);
      if (state.fail === name) return new Response(null, { status: 502 });
      const data = Buffer.from(await body.arrayBuffer());
      bytes.set(name, data);
      Object.assign(asset, {
        state: 'uploaded', size: data.length, digest: 'sha256:' + crypto.createHash('sha256').update(data).digest('hex')
      });
      return Response.json(asset);
    }
    const asset = release.assets.find(item => endpoint === '/releases/assets/' + item.id);
    assert.ok(asset);
    if (method === 'DELETE') {
      assert.equal(asset.state, 'starter');
      release.assets.splice(release.assets.indexOf(asset), 1);
      return new Response(null, { status: 204 });
    }
    return new Response(bytes.get(asset.name));
  });

  async function metadata() {
    for (const [feed, names] of [
      // Windows: x64 installer is primary, ARM64 installer is the second entry.
      ['latest.yml', [files('windows')[0], files('windows-arm64')[0]]],
      ['latest-linux.yml', files('linux')],
      ['latest-mac.yml', [...files('mac-arm64').reverse(), ...files('mac-x64').reverse()]]
    ]) {
      const rows = [];
      for (const url of names) {
        const data = fs.readFileSync(file(url));
        if (feed !== 'latest-linux.yml') await buildBlockMap(file(url), 'gzip', file(url + '.blockmap'));
        rows.push({ url, sha512: sha512(data), size: data.length });
      }
      fs.writeFileSync(file(feed), yaml.dump({ version, files: rows, path: rows[0].url, sha512: rows[0].sha512 }));
    }
  }
  const run = (platform, releaseType) => publish({
    platform, version, revision, repository, releaseType, dir, api: github(repository, 'offline'),
    notes: '<!-- app-update-notes:zh:start -->\n### 修复\n- 测试。\n<!-- app-update-notes:zh:end -->',
    template: fs.readFileSync(DEFAULT_TEMPLATE, 'utf8')
  });
  return { file, state, bytes, run, metadata };
}

test('iOS can publish first and a stale create conflict recovers the same page', async t => {
  const { state, run } = fixture(t);
  await run('ios');
  const first = state.release;
  assert.match(first.body, /未签名 IPA/);
  assert.doesNotMatch(first.body, /\.apk|\.dmg|\.zip|\.tar\.gz/);
  state.stale = true;
  await run('android');
  assert.equal(state.release, first);
  assert.match(first.body, /\.apk.*\n.*\.ipa/);
});

test('mobile first, failed desktop upload, retry, completion and late writers preserve one release', async t => {
  const { file, state, bytes, run, metadata } = fixture(t);
  await run('android', 'release');
  const page = state.release;
  assert.match(page.body, /已用长期签名密钥签名/);
  assert.doesNotMatch(page.body, /\.ipa|\.dmg|\.deb|\.exe|\.tar\.gz|docker pull/);
  await run('ios');
  assert.match(page.body, /未签名 IPA/);
  const apk = files('android')[0];
  fs.writeFileSync(file(apk), 'different rebuild');
  await run('android');
  assert.equal(bytes.get(apk).toString(), apk);

  state.fail = files('linux')[1];
  await assert.rejects(run('linux'), /502/);
  assert.match(page.body, /\.apk.*\n.*\.ipa/);
  assert.doesNotMatch(page.body, /\.deb/);
  await assert.rejects(run('finalize', 'release'), /Missing uploaded asset/);
  state.fail = null;
  await run('linux');
  await run('mac-x64');
  assert.match(page.body, /x64\.dmg/);
  assert.doesNotMatch(page.body, /arm64\.dmg/);
  for (const key of ['mac-arm64', 'windows', 'windows-arm64']) await run(key);
  assert.ok(page.body.includes(PARTIAL_MARKER));
  // 8 RELEASE_ARTIFACTS rows + 2 extra mac .zip files generated by platformFiles.
  assert.equal(bytes.size, 10);
  for (const name of bytes.keys()) assert.doesNotMatch(name, /latest|blockmap/);

  // A full rerun may have newly signed bytes in Actions. Keep the original setup.
  const setup = files('windows')[0];
  const arm64Setup = files('windows-arm64')[0];
  fs.writeFileSync(file(setup), 'signed again');
  await metadata();
  state.fail = 'latest-mac.yml';
  await assert.rejects(run('finalize'), /502/);
  assert.ok(page.body.includes(PARTIAL_MARKER));
  state.fail = null;
  assert.equal(await run('finalize'), false);
  const winFeed = yaml.load(bytes.get('latest.yml').toString());
  assert.deepEqual(winFeed.files.map(row => row.url), [setup, arm64Setup]);
  assert.equal(winFeed.path, setup);
  assert.equal(winFeed.sha512, sha512(bytes.get(setup)));
  assert.equal(winFeed.files[0].sha512, sha512(bytes.get(setup)));
  assert.equal(winFeed.files[1].sha512, sha512(bytes.get(arm64Setup)));
  assert.ok(bytes.has(setup + '.blockmap'), 'x64 NSIS blockmap must be uploaded at finalize');
  assert.ok(bytes.has(arm64Setup + '.blockmap'), 'arm64 NSIS blockmap must be uploaded at finalize');
  assert.equal(yaml.load(bytes.get('latest-mac.yml').toString()).files.length, 4);
  assert.ok(!page.body.includes(PARTIAL_MARKER));
  assert.equal(page.prerelease, true);
  assert.equal(page.make_latest, 'false');
  assert.doesNotMatch(page.body, /:latest/);
  assert.equal(page.body.match(/releases\/download\//g).length, RELEASE_ARTIFACTS.length);
  const preview = structuredClone(page);
  await run('ios');
  assert.deepEqual(page, preview);
  assert.equal(await run('finalize', 'release'), true);
  assert.equal(page.prerelease, false);
  assert.equal(page.make_latest, 'true');
  assert.match(page.body, /:latest/);
  const stable = structuredClone(page);
  await run('android');
  assert.equal(await run('finalize'), false);
  assert.deepEqual(page, stable);
});

test('wrong tag, missing local output, incomplete updater matrix and old promotion fail closed', async t => {
  const { state, file, run, metadata } = fixture(t);
  state.revision = 'b'.repeat(40);
  await assert.rejects(run('ios'), /Tag moved/);
  state.revision = revision;
  const ipa = files('ios')[0];
  fs.writeFileSync(file(ipa), '');
  await assert.rejects(run('ios'), /Invalid release file/);
  assert.equal(state.release, null);
  fs.writeFileSync(file(ipa), ipa);
  for (const key of platforms) await run(key);
  await metadata();
  const winFeed = file('latest.yml');
  const winDoc = yaml.load(fs.readFileSync(winFeed, 'utf8'));
  winDoc.files = winDoc.files.filter(row => row.url !== files('windows-arm64')[0]);
  fs.writeFileSync(winFeed, yaml.dump(winDoc));
  await assert.rejects(run('finalize', 'release'), /Invalid updater matrix/);
  await metadata();
  const arm64Primary = yaml.load(fs.readFileSync(winFeed, 'utf8'));
  arm64Primary.path = files('windows-arm64')[0];
  arm64Primary.sha512 = arm64Primary.files.find(row => row.url === arm64Primary.path).sha512;
  fs.writeFileSync(winFeed, yaml.dump(arm64Primary));
  await assert.rejects(run('finalize', 'release'), /Invalid updater matrix/);
  await metadata();
  fs.rmSync(file(files('windows-arm64')[0] + '.blockmap'));
  await assert.rejects(run('finalize', 'release'), /Missing blockmap: Jiran-Setup-3\.2\.1-arm64\.exe\.blockmap/);
  await metadata();
  const mac = file('latest-mac.yml');
  const doc = yaml.load(fs.readFileSync(mac, 'utf8'));
  doc.files.pop();
  fs.writeFileSync(mac, yaml.dump(doc));
  await assert.rejects(run('finalize', 'release'), /Invalid updater matrix/);
  await metadata();
  state.latest = { tag_name: 'v4.0.0' };
  await assert.rejects(run('finalize', 'release'), /backwards/);
  assert.ok(state.release.body.includes(PARTIAL_MARKER));
  assert.equal(state.release.prerelease, true);
});
