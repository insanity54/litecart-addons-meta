'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const upload = require('../scripts/upload');

function tempZip() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'litecart-meta-upload-'));
  const zip = path.join(dir, 'release.zip');
  fs.writeFileSync(zip, 'fake zip contents');
  return { dir, zip, sha: upload.sha256File(zip) };
}

function validAuth(sha, overrides = {}) {
  return {
    module: 'litecart-postage',
    version: '1.2.3',
    zipSha256: sha,
    nonce: '0123456789abcdef0123456789abcdef',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

const ctx = { module: 'litecart-postage', version: '1.2.3' };

test('parseArgs collects publish options', () => {
  const opts = upload.parseArgs(['--module', 'litecart-postage', '--version', '1.2.3', '--zip', 'a.zip', '--dry-run']);
  assert.equal(opts.module, 'litecart-postage');
  assert.equal(opts.version, '1.2.3');
  assert.equal(opts.dryRun, true);
});

test('assertVersion accepts semver and date versions, rejects junk', () => {
  upload.assertVersion('1.2.3');
  upload.assertVersion('2026-01-02');
  assert.throws(() => upload.assertVersion('v1; rm -rf /'));
  assert.throws(() => upload.assertVersion(''));
});

test('validateAuthorization accepts a matching, fresh authorization', () => {
  const { sha } = tempZip();
  assert.equal(upload.validateAuthorization(validAuth(sha), { ...ctx, zipSha256: sha }).module, 'litecart-postage');
});

test('validateAuthorization refuses module/version/sha mismatch', () => {
  const { sha } = tempZip();
  const otherSha = crypto.createHash('sha256').update('other').digest('hex');
  assert.throws(() => upload.validateAuthorization(validAuth(sha, { module: 'litecart-shippo' }), { ...ctx, zipSha256: sha }), /not "litecart-postage"/);
  assert.throws(() => upload.validateAuthorization(validAuth(sha, { version: '9.9.9' }), { ...ctx, zipSha256: sha }), /not "1.2.3"/);
  assert.throws(() => upload.validateAuthorization(validAuth(otherSha), { ...ctx, zipSha256: sha }), /does not match/);
});

test('validateAuthorization refuses expired authorizations', () => {
  const { sha } = tempZip();
  const expired = validAuth(sha, { expiresAt: new Date(Date.now() - 1000).toISOString() });
  assert.throws(() => upload.validateAuthorization(expired, { ...ctx, zipSha256: sha }), /expired/);
});

test('nonce is single-use: replay is refused', () => {
  const { dir } = tempZip();
  const state = path.join(dir, 'state');
  upload.consumeNonce('nonce-value-0123456789', state);
  assert.throws(() => upload.consumeNonce('nonce-value-0123456789', state), /already been used/);
  upload.consumeNonce('a-different-nonce-value', state); // distinct nonce is fine
  fs.rmSync(dir, { recursive: true, force: true });
});

test('dry run validates the zip and prints its sha256 without launching a browser', () => {
  const { dir, zip, sha } = tempZip();
  try {
    const script = path.join(__dirname, '..', 'scripts', 'upload.js');
    const out = require('node:child_process').execFileSync(
      'node',
      [script, '--module', 'litecart-postage', '--version', '1.2.3', '--zip', zip, '--dry-run'],
      { encoding: 'utf8' }
    );
    assert.match(out, new RegExp(sha));
    assert.match(out, /nothing launched/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
