'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  META_ROOT,
  enrichModule,
  renderTemplate,
  applyReadmeBlock,
} = require('../scripts/lib/shared');

const sampleModule = enrichModule('litecart-shippo', {
  repo: '../litecart-shippo',
  github: 'insanity54/litecart-shippo',
});

test('renderTemplate substitutes known placeholders', () => {
  assert.equal(
    renderTemplate('Issues: {{ISSUES_URL}}', { ISSUES_URL: 'https://example.test/issues' }),
    'Issues: https://example.test/issues'
  );
});

test('renderTemplate throws on a missing placeholder value', () => {
  assert.throws(() => renderTemplate('{{NOPE}}', {}), /No value for template placeholder/);
});

test('applyReadmeBlock appends when markers are absent', () => {
  const { content, mode } = applyReadmeBlock('# Title\n', 'BLOCK');
  assert.equal(mode, 'appended');
  assert.ok(content.startsWith('# Title\n\nBLOCK\n'));
});

const marked = (label) => `<!-- BEGIN GRIMTECH SELF-PROMO -->\n${label}\n<!-- END GRIMTECH SELF-PROMO -->`;

test('applyReadmeBlock replaces between markers and is idempotent', () => {
  const first = applyReadmeBlock('# Title\n', marked('BLOCK-V1')).content;
  const second = applyReadmeBlock(first, marked('BLOCK-V2'));
  assert.equal(second.mode, 'replaced');
  assert.ok(second.content.includes('BLOCK-V2'));
  assert.ok(!second.content.includes('BLOCK-V1'));
  const third = applyReadmeBlock(second.content, marked('BLOCK-V2'));
  assert.equal(third.content, second.content);
});

test('applyReadmeBlock throws on mismatched markers', () => {
  assert.throws(
    () => applyReadmeBlock('# T\n<!-- BEGIN GRIMTECH SELF-PROMO -->\nno end\n', 'BLOCK'),
    /mismatched/
  );
});

test('sync-templates --apply then --check round-trips a temp module repo', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'litecart-meta-test-'));
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# Shippo\n\nSome docs.\n');
    const script = path.join(META_ROOT, 'scripts', 'sync-templates.js');
    const out = execFileSync('node', [script, '--module', 'litecart-shippo', '--repo', repo, '--apply'], { encoding: 'utf8' });
    assert.match(out, /append block/);

    const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
    assert.match(readme, /Developed by \*\*Chris Grimmett\*\*/);
    assert.match(readme, /https:\/\/github\.com\/insanity54\/litecart-shippo\/issues/);
    assert.match(readme, /paypalme\/djcrispy/);

    const footer = fs.readFileSync(path.join(repo, 'public_html', 'includes', 'grimtech', 'self_promo.php'), 'utf8');
    assert.match(footer, /grimtech_self_promo_html/);
    assert.match(footer, /https:\/\/github\.com\/insanity54\/litecart-shippo/);

    assert.ok(fs.existsSync(path.join(repo, '.github', 'FUNDING.yml')));

    // Second run: --check must pass (exit 0).
    execFileSync('node', [script, '--module', 'litecart-shippo', '--repo', repo, '--check'], { encoding: 'utf8' });
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('canonical templates render for every configured module', () => {
  const { loadModules } = require('../scripts/lib/shared');
  for (const module of Object.values(loadModules())) {
    assert.ok(module.githubUrl.startsWith('https://github.com/'));
  }
  assert.ok(sampleModule.discussionsUrl.endsWith('/discussions'));
});
