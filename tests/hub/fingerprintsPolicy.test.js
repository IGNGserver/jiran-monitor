'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const {
  createCredentialKeyring,
  decryptCredential,
  encryptCredential
} = require('../../src/hub/accountCrypto');
const {
  canonical, createAllowlist, destination, keyring, seal, resolveAuthorizer,
  isPrivateAddress, isPublicUnicast, isBlockedMetadataAddress, LIMITS
} = require('../../src/hub/fingerprints/policy');

function key() {
  return crypto.randomBytes(32).toString('hex');
}

async function resolveMap(map) {
  return async host => {
    if (!Object.hasOwn(map, host)) {
      const error = new Error('not found');
      error.code = 'ENOTFOUND';
      throw error;
    }
    return map[host];
  };
}

test('credential envelope AAD stays backward compatible and rejects binding changes', () => {
  const material = key();
  const legacy = encryptCredential({ apiKey: 'legacy-secret' }, material);
  assert.equal(legacy.aadVersion, undefined);
  assert.deepEqual(decryptCredential(legacy, material), { apiKey: 'legacy-secret' });

  const bound = encryptCredential({ apiKey: 'bound-secret' }, material, { aad: 'binding-context' });
  assert.equal(bound.aadVersion, 1);
  assert.ok(bound.aad);
  assert.deepEqual(decryptCredential(bound, material, [], { aad: 'binding-context' }), { apiKey: 'bound-secret' });
  assert.throws(() => decryptCredential(bound, material), /binding mismatch/i);
  assert.throws(() => decryptCredential(bound, material, [], { aad: 'other-context' }), /binding mismatch/i);
  assert.throws(() => decryptCredential(legacy, material, [], { aad: 'binding-context' }), /binding mismatch/i);

  const previous = key();
  const rotated = encryptCredential({ apiKey: 'rotated' }, previous, { aad: 'ctx' });
  assert.deepEqual(decryptCredential(rotated, key(), [previous], { aad: 'ctx' }), { apiKey: 'rotated' });
  const ring = createCredentialKeyring(material, [previous]);
  assert.equal(ring.current.version.length, 16);
});

test('dedicated keyring parsing is strict and supports previous keys', () => {
  const current = key();
  const previous = key();
  const ring = keyring(current, [previous]);
  assert.equal(ring.current.key.length, 32);
  assert.equal(ring.entries.length, 2);
  for (const bad of ['', 'short', 'z'.repeat(64), `${key()}00`, null]) {
    assert.throws(() => keyring(bad, []), error => error.safe && error.code === 'keyring_unavailable' && error.status === 503);
  }
  assert.throws(() => keyring(current, ['bad']), error => error.safe && error.code === 'keyring_unavailable');
  const base64 = Buffer.from(current, 'hex').toString('base64');
  assert.equal(keyring(base64, []).current.key.toString('hex'), current);
});

test('credential binding covers purpose, profile, auth kind, binding revision, protocol and canonical base', () => {
  const ring = keyring(key());
  const p = {
    id: crypto.randomUUID(),
    authKind: 'api_key',
    bindingRev: 1,
    protocol: 'openai_chat',
    baseUrl: canonical('https://gateway.example/v1'),
    requestedModel: 'chat-default',
    expectedModel: 'atlas-3'
  };
  const envelope = seal(p, 'secret-api-key', ring);
  assert.equal(JSON.stringify(envelope).includes('secret-api-key'), false);
  const authorizer = resolveAuthorizer(p, envelope, ring);
  const headers = {};
  authorizer.apply(headers);
  assert.equal(headers.authorization, 'Bearer secret-api-key');
  assert.equal(authorizer.contains('x secret-api-key y'), true);
  assert.equal(authorizer.safeLabel('atlas-3'), 'atlas-3');
  assert.equal(authorizer.safeLabel('secret-api-key'), null);
  assert.equal(authorizer.safeLabel('sk-live-1234567890'), null);

  const variants = [
    { ...p, id: crypto.randomUUID() },
    { ...p, bindingRev: 2 },
    { ...p, protocol: 'openai_responses' },
    { ...p, baseUrl: 'https://gateway.example/v2' }
  ];
  for (const changed of variants) {
    assert.throws(() => resolveAuthorizer(changed, envelope, ring),
      error => error.safe && error.code === 'binding_unavailable', JSON.stringify(changed));
  }
  assert.throws(() => resolveAuthorizer({ ...p, authKind: 'oauth_grant' }, envelope, ring),
    error => error.safe && error.code === 'unsupported_auth' && error.status === 422);
  const tampered = { ...envelope, aad: Buffer.from('tamper').toString('base64') };
  assert.throws(() => resolveAuthorizer(p, tampered, ring), error => error.code === 'binding_unavailable');
  const noAad = { ...envelope };
  delete noAad.aadVersion;
  delete noAad.aad;
  assert.throws(() => resolveAuthorizer(p, noAad, ring), error => error.code === 'binding_unavailable');
  assert.throws(() => seal({ ...p, baseUrl: 'https://gateway.example/secret-api-key' }, 'secret-api-key', ring),
    error => error.code === 'credential_in_profile');
  assert.throws(() => seal(p, 'bad key', ring), error => error.code === 'invalid_credential');
  assert.throws(() => seal(p, 'a'.repeat(4097), ring), error => error.code === 'invalid_credential');
  assert.throws(() => seal(p, 'secret-api-key', null), error => error.code === 'keyring_unavailable');
});

test('key rotation can rewrap without changing the binding revision', () => {
  const first = key();
  const second = key();
  const oldRing = keyring(first);
  const p = {
    id: crypto.randomUUID(), authKind: 'api_key', bindingRev: 4,
    protocol: 'anthropic_messages', baseUrl: canonical('https://gateway.example/v1')
  };
  const oldEnvelope = seal(p, 'secret-api-key', oldRing);
  const newRing = keyring(second, [first]);
  const authorizer = resolveAuthorizer(p, oldEnvelope, newRing);
  const before = {};
  authorizer.apply(before);
  assert.equal(before['x-api-key'], 'secret-api-key');
  const rewrapped = authorizer.rewrap();
  assert.equal(rewrapped.keyVersion, newRing.current.version);
  const after = {};
  resolveAuthorizer(p, rewrapped, newRing).apply(after);
  assert.equal(after['x-api-key'], 'secret-api-key');
  assert.throws(() => resolveAuthorizer(p, oldEnvelope, keyring(second)), error => error.code === 'binding_unavailable');
  const again = {};
  resolveAuthorizer(p, rewrapped, keyring(second)).apply(again);
  assert.equal(again['x-api-key'], 'secret-api-key');
});

test('canonical base rejects ambiguous, encoded and full-operation URLs', () => {
  assert.equal(canonical('https://Gateway.Example:443/v1/'), 'https://gateway.example/v1');
  assert.equal(canonical('https://gateway.example'), 'https://gateway.example');
  assert.equal(canonical('http://192.168.1.5:11434/v1'), 'http://192.168.1.5:11434/v1');
  assert.equal(canonical('http://[fc00::1]:8080/api'), 'http://[fc00::1]:8080/api');
  const invalid = [
    'ftp://gateway.example/v1',
    'https://user:pass@gateway.example/v1',
    'https://gateway.example/v1?x=1',
    'https://gateway.example/v1#x',
    'https://gateway.example/v1/../v2',
    'https://gateway.example/v1/./v2',
    'https://gateway.example//v1',
    'https://gateway.example/v1%2f..',
    'https://gateway.example/v1\\x',
    'https://gateway.example/chat/completions',
    'https://gateway.example/responses',
    'https://gateway.example/messages',
    'https://gateway.example/chat',
    'https://gateway.example/v1?',
    ' https://gateway.example/v1',
    'https://gateway.example:0/v1',
    'not a url',
    ''
  ];
  for (const raw of invalid) {
    assert.throws(() => canonical(raw), error => error.safe && error.code === 'invalid_endpoint', raw);
  }
});

test('public destination policy requires HTTPS 443 and only public answers', async () => {
  const allowlist = createAllowlist('');
  const resolve = await resolveMap({
    'gateway.example': [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }
    ],
    'private.example': [{ address: '192.168.1.10', family: 4 }],
    'mixed.example': [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }],
    'doc.example': [{ address: '198.51.100.20', family: 4 }],
    'v6doc.example': [{ address: '2001:db8::5', family: 6 }],
    'loop.example': [{ address: '127.0.0.1', family: 4 }]
  });
  const record = await destination('https://gateway.example/v1', allowlist, { resolve });
  assert.deepEqual(record, { address: '93.184.216.34', family: 4 });
  for (const base of [
    'http://gateway.example/v1',
    'https://gateway.example:8443/v1',
    'https://93.184.216.34/v1',
    'https://localhost/v1',
    'https://gateway.internal/v1',
    'https://private.example/v1',
    'https://mixed.example/v1',
    'https://doc.example/v1',
    'https://v6doc.example/v1',
    'https://loop.example/v1'
  ]) {
    await assert.rejects(() => destination(base, allowlist, { resolve }),
      error => error.safe && error.code === 'unsafe_endpoint', base);
  }
  await assert.rejects(() => destination('https://missing.example/v1', allowlist, { resolve }),
    error => error.safe && error.code === 'dns_failure');
});

test('LAN allowlist and explicit per-profile opt-in allow private HTTP endpoints without opening SSRF', async () => {
  const allowlist = createAllowlist('http://homelab.lan:11434/v1, https://192.168.1.20');
  assert.equal(allowlist.size, 2);
  assert.equal(allowlist.has('http://homelab.lan:11434/v1'), true);
  assert.equal(allowlist.has('https://192.168.1.20/v2'), true);
  assert.equal(allowlist.has('http://homelab.lan:11434/v2'), false);
  assert.equal(createAllowlist('http://192.168.1.5:8080/v1').has('http://192.168.1.5:8080/v1/models'), false);
  assert.equal(createAllowlist('http://192.168.1.5:8080').has('http://192.168.1.5:8080/v1'), true);

  const resolve = await resolveMap({
    'homelab.lan': [{ address: '192.168.1.40', family: 4 }],
    'dns-public.example': [
      { address: '203.0.113.9', family: 4 }
    ],
    'mixed.example': [{ address: '192.168.1.40', family: 4 }, { address: '8.8.8.8', family: 4 }],
    'metadata.example': [{ address: '169.254.169.254', family: 4 }]
  });
  const allowed = await destination('http://homelab.lan:11434/v1', allowlist, { resolve });
  assert.deepEqual(allowed, { address: '192.168.1.40', family: 4 });
  const originAllowed = await destination('http://192.168.1.5:8080/v1/models', createAllowlist('http://192.168.1.5:8080'), { resolve });
  assert.deepEqual(originAllowed, { address: '192.168.1.5', family: 4 });

  const optIn = await destination('http://homelab.lan:11434/v1', createAllowlist(''), { resolve, allowPrivate: true });
  assert.equal(optIn.address, '192.168.1.40');
  const loopback = await destination('http://127.0.0.1:11434/v1', createAllowlist(''), { resolve, allowPrivate: true });
  assert.equal(loopback.address, '127.0.0.1');
  const ipv6 = await destination('http://[fc00::1]:11434/v1', createAllowlist(''), { resolve, allowPrivate: true });
  assert.equal(ipv6.address, 'fc00::1');

  for (const rejected of [
    ['http://homelab.lan:11434/v1', false],
    ['http://metadata.example/v1', true],
    ['http://169.254.169.254/latest', true],
    ['http://[fd00:ec2::254]/latest', true],
    ['http://[::ffff:169.254.169.254]/latest', true],
    ['http://mixed.example/v1', true],
    ['http://metadata.google.internal/v1', true]
  ]) {
    await assert.rejects(() => destination(rejected[0], createAllowlist(''), { resolve, allowPrivate: rejected[1] }),
      error => error.safe && error.code === 'unsafe_endpoint', rejected[0]);
  }
  // A public hostname still resolves to public addresses when private opt-in is set.
  const publicHost = await destination('https://gateway.example/v1', createAllowlist(''), {
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    allowPrivate: true
  });
  assert.equal(publicHost.address, '93.184.216.34');
});

test('address classification helpers keep special-use ranges out of both classes', () => {
  assert.equal(isPrivateAddress('10.1.2.3'), true);
  assert.equal(isPrivateAddress('172.16.0.1'), true);
  assert.equal(isPrivateAddress('172.32.0.1'), false);
  assert.equal(isPrivateAddress('192.168.1.1'), true);
  assert.equal(isPrivateAddress('127.0.0.1'), true);
  assert.equal(isPrivateAddress('100.64.0.1'), true);
  assert.equal(isPrivateAddress('169.254.1.1'), false);
  assert.equal(isPrivateAddress('fc00::1'), true);
  assert.equal(isPrivateAddress('::1'), true);
  assert.equal(isPrivateAddress('fe80::1'), false);
  assert.equal(isBlockedMetadataAddress('169.254.169.254'), true);
  assert.equal(isBlockedMetadataAddress('169.254.170.2'), true);
  assert.equal(isBlockedMetadataAddress('100.100.100.200'), true);
  assert.equal(isBlockedMetadataAddress('fd00:ec2::254'), true);
  assert.equal(isBlockedMetadataAddress('::ffff:169.254.169.254'), true);
  assert.equal(isPublicUnicast('8.8.8.8'), true);
  assert.equal(isPublicUnicast('198.51.100.10'), false);
  assert.equal(isPublicUnicast('2001:db8::1'), false);
  assert.equal(isPublicUnicast('2606:4700:4700::1111'), true);
  assert.equal(LIMITS.maxProfiles, 50);
});
