#!/usr/bin/env node
'use strict';

/**
 * Publish a module release zip to the LiteCart add-on registry
 * (https://www.litecart.net/en/addons/) via browser automation.
 * The registry has no API, so this drives a real (visible) Chromium
 * with Playwright: a human logs in and navigates to the upload form,
 * the script fills in the zip/version/notes, and a human confirms
 * before anything is submitted.
 *
 * AUTHORIZATION — read before running:
 * Agents must never run this script in a mode that launches a
 * browser (see AGENTS.md). A human manager issues a one-time
 * authorization file (templates/upload-authorization.example.json)
 * bound to module + version + zip sha256 + expiry + single-use
 * nonce. This script verifies the file and consumes the nonce
 * BEFORE launching the browser; a replayed or expired authorization
 * is refused. --dry-run launches no browser, needs no authorization,
 * and prints the zip sha256 a manager needs to write the file.
 *
 * First run for a new form layout: run --probe (by a human), navigate
 * to the upload form, and let it dump the form fields to
 * artifacts/probe-*.json. Calibrated selectors can then be committed
 * to selectors.json, or per-module in modules.json.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { META_ROOT, loadModules } = require('./lib/shared');

const REGISTRY_BASE = 'https://www.litecart.net/en/addons/';

const USAGE = `Usage: node scripts/upload.js --module <key> --version <v> --zip <path.zip> [options]
       node scripts/upload.js --probe [--module <key>]

Required (publish mode):
  --module <key>            Module key from modules.json
  --version <v>             Release version, e.g. 1.2.3 or 2026-01-02
  --zip <path>              Release zip to upload

Options:
  --notes <text>            Changelog/notes text (default: from --notes-file or generated)
  --notes-file <path>       Read changelog/notes from a text file
  --registry-url <url>      Override the registry page URL
  --authorization-file <p>  One-time authorization JSON (default:
                            ~/.config/litecart-addons-meta/upload-authorization.json)
  --probe                   Launch browser, dump form fields for selector
                            calibration to artifacts/, submit nothing
  --headless                Run browser headless (not recommended: login is manual)
  --dry-run                 Validate args/zip only; print sha256 + the
                            authorization skeleton. No browser, nothing sent.
  --help                    Show this help
`;

function parseArgs(argv) {
  const opts = { headed: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--module': opts.module = argv[++i]; break;
      case '--version': opts.version = argv[++i]; break;
      case '--zip': opts.zip = argv[++i]; break;
      case '--notes': opts.notes = argv[++i]; break;
      case '--notes-file': opts.notesFile = argv[++i]; break;
      case '--registry-url': opts.registryUrl = argv[++i]; break;
      case '--authorization-file': opts.authorizationFile = argv[++i]; break;
      case '--probe': opts.probe = true; break;
      case '--dry-run': opts.dryRun = true; break;
      case '--headless': opts.headed = false; break;
      case '--help':
      case '-h': opts.help = true; break;
      default: throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function assertVersion(version) {
  if (!version || !/^[0-9]+(\.[0-9]+)*$|^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(version)) {
    throw new Error(`Invalid --version "${version}" (expected e.g. 1.2.3 or 2026-01-02)`);
  }
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function stateDir() {
  if (process.env.LITECART_STATE_DIR) return process.env.LITECART_STATE_DIR;
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'litecart-addons-meta');
}

function defaultAuthorizationFile() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'litecart-addons-meta', 'upload-authorization.json');
}

function loadAuthorization(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Authorization file not found: ${filePath}\n` +
      'A human manager must issue a one-time authorization first. ' +
      'Run with --dry-run to get the zip sha256, then see templates/upload-authorization.example.json.'
    );
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Authorization file is not valid JSON: ${err.message}`);
  }
}

function validateAuthorization(auth, { module, version, zipSha256, now = new Date() }) {
  for (const field of ['module', 'version', 'zipSha256', 'nonce', 'expiresAt']) {
    if (!auth || typeof auth[field] !== 'string' || auth[field] === '') {
      throw new Error(`Authorization file is missing required field "${field}"`);
    }
  }
  if (auth.module !== module) {
    throw new Error(`Authorization is for module "${auth.module}", not "${module}" — refusing.`);
  }
  if (auth.version !== version) {
    throw new Error(`Authorization is for version "${auth.version}", not "${version}" — refusing.`);
  }
  if (auth.zipSha256.toLowerCase() !== zipSha256.toLowerCase()) {
    throw new Error('Authorization zipSha256 does not match the zip being uploaded — refusing.');
  }
  if (auth.nonce.length < 16) {
    throw new Error('Authorization nonce is too short (generate one with: openssl rand -hex 16)');
  }
  const expires = new Date(auth.expiresAt);
  if (Number.isNaN(expires.getTime())) {
    throw new Error(`Authorization expiresAt is not a valid date: "${auth.expiresAt}"`);
  }
  if (expires.getTime() <= now.getTime()) {
    throw new Error(`Authorization expired at ${auth.expiresAt} — refusing. Ask the manager for a fresh one.`);
  }
  if (expires.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
    throw new Error('Authorization expires more than 24h in the future — refusing (keep authorizations short-lived).');
  }
  return auth;
}

/** One-time use: record the nonce hash; a replay on any later run is refused. */
function consumeNonce(nonce, dir = stateDir()) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'used-nonces.json');
  const used = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const hash = crypto.createHash('sha256').update(nonce).digest('hex');
  if (used.includes(hash)) {
    throw new Error('Authorization nonce has already been used — refusing (authorizations are one-time).');
  }
  used.push(hash);
  fs.writeFileSync(file, JSON.stringify(used, null, 2));
}

function resolveModule(key) {
  const modules = loadModules();
  const module = modules[key];
  if (!module) throw new Error(`Unknown module "${key}" (see modules.json)`);
  return module;
}

function registryUrlFor(module, opts) {
  if (opts.registryUrl) return opts.registryUrl;
  const reg = module.registry || {};
  if (reg.id) return `${REGISTRY_BASE}${reg.id}/${reg.slug || module.name}`;
  return REGISTRY_BASE;
}

function loadSelectors(module) {
  const selectors = {
    fileInput: 'input[type="file"]',
    versionInput: 'input[name*="version" i], input[id*="version" i]',
    notesInput: 'textarea[name*="changelog" i], textarea[id*="changelog" i], textarea[name*="notes" i], textarea[id*="notes" i], textarea[name*="description" i], textarea[id*="description" i], textarea',
    submitButton: 'button[type="submit"], input[type="submit"]',
  };
  const fromFile = path.join(META_ROOT, 'selectors.json');
  if (fs.existsSync(fromFile)) {
    Object.assign(selectors, JSON.parse(fs.readFileSync(fromFile, 'utf8')));
  }
  if (module && module.registry && module.registry.selectors) {
    for (const [k, v] of Object.entries(module.registry.selectors)) {
      if (v) selectors[k] = v;
    }
  }
  if (process.env.LITECART_SELECTORS_JSON) {
    Object.assign(selectors, JSON.parse(process.env.LITECART_SELECTORS_JSON));
  }
  return selectors;
}

function prompt(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => {
    rl.close();
    resolve(answer.trim());
  }));
}

function artifactsDir() {
  const dir = path.join(META_ROOT, 'artifacts');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Dump form structure (values redacted) so selectors can be calibrated. */
async function dumpForms(page) {
  return page.evaluate(() => {
    const describe = (el) => {
      const id = el.id || '';
      let label = '';
      if (id) {
        const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (lab) label = lab.textContent.trim().slice(0, 80);
      }
      if (!label && el.labels && el.labels[0]) label = el.labels[0].textContent.trim().slice(0, 80);
      return {
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        name: el.getAttribute('name') || '',
        id,
        label,
        // Never record field values: forms carry CSRF tokens etc.
        valueRecorded: false,
      };
    };
    return [...document.querySelectorAll('form')].map((form) => ({
      action: form.getAttribute('action') || '',
      method: (form.getAttribute('method') || '').toLowerCase(),
      fields: [...form.querySelectorAll('input, textarea, select, button')].map(describe),
    }));
  });
}

async function launchBrowser(opts) {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error('Playwright is not installed. Run: npm install && npx playwright install chromium');
  }
  const profileDir = process.env.LITECART_BROWSER_PROFILE || path.join(stateDir(), 'browser-profile');
  const context = await playwright.chromium.launchPersistentContext(profileDir, {
    headless: !opts.headed,
    viewport: { width: 1280, height: 900 },
  });
  return context;
}

async function fillFirst(page, selector, action, label) {
  if (!selector) return false;
  const loc = page.locator(selector);
  const count = await loc.count().catch(() => 0);
  if (count === 0) {
    process.stdout.write(`  warning: no ${label} field matched (${selector})\n`);
    return false;
  }
  await action(loc.first());
  return true;
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const module = opts.module ? resolveModule(opts.module) : null;

  // --- Probe mode: launch browser, calibrate, submit nothing. ---
  // The authorization file is used here only as a freshness +
  // one-time gate (a probe is not bound to a module/version/zip);
  // managers issue a separate authorization for probe runs.
  if (opts.probe) {
    const authFile = opts.authorizationFile || defaultAuthorizationFile();
    const auth = loadAuthorization(authFile);
    validateAuthorization(auth, {
      module: auth.module,
      version: auth.version,
      zipSha256: auth.zipSha256,
    });
    consumeNonce(auth.nonce);
    process.stdout.write('Authorization accepted. Launching browser for selector probe (nothing will be submitted).\n');
    const context = await launchBrowser(opts);
    try {
      const page = await context.newPage();
      await page.goto(registryUrlFor(module || { name: 'probe', registry: {} }, opts), { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (opts.headed) {
        await prompt('Log in and navigate to the add-on upload form, then press Enter here to dump the form fields… ');
      }
      const dump = await dumpForms(page);
      const out = path.join(artifactsDir(), `probe-${timestamp()}.json`);
      fs.writeFileSync(out, JSON.stringify({ url: page.url(), forms: dump }, null, 2));
      process.stdout.write(`Probe dump written to ${out} (${dump.length} form(s)). Calibrate selectors.json from it; nothing was submitted.\n`);
    } finally {
      await context.close();
    }
    return 0;
  }

  // --- Publish mode: validate everything before touching a browser. ---
  if (!opts.module) throw new Error('--module is required (see modules.json)');
  if (!opts.version) throw new Error('--version is required');
  if (!opts.zip) throw new Error('--zip is required');
  assertVersion(opts.version);

  const zipPath = path.resolve(opts.zip);
  if (!fs.existsSync(zipPath)) throw new Error(`Zip not found: ${zipPath}`);
  const zipSha256 = sha256File(zipPath);
  const url = registryUrlFor(module, opts);

  if (opts.dryRun) {
    const skeleton = {
      module: opts.module,
      version: opts.version,
      zipSha256,
      nonce: '<openssl rand -hex 16>',
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    };
    process.stdout.write(
      `Dry run — nothing launched, nothing uploaded.\n` +
      `  module:     ${opts.module}\n` +
      `  version:    ${opts.version}\n` +
      `  zip:        ${zipPath}\n` +
      `  zipSha256:  ${zipSha256}\n` +
      `  target:     ${url}\n\n` +
      `A human manager must now write an authorization file (see templates/upload-authorization.example.json):\n` +
      `${JSON.stringify(skeleton, null, 2)}\n`
    );
    return 0;
  }

  const authFile = opts.authorizationFile || defaultAuthorizationFile();
  const auth = loadAuthorization(authFile);
  validateAuthorization(auth, { module: opts.module, version: opts.version, zipSha256 });
  consumeNonce(auth.nonce);
  process.stdout.write('Authorization accepted (nonce consumed — this run cannot be replayed).\n');

  let notes = opts.notes || '';
  if (opts.notesFile) notes = fs.readFileSync(path.resolve(opts.notesFile), 'utf8').trim();
  if (!notes) notes = `Release ${opts.version} of ${opts.module}. ${module.githubUrl}`;

  const selectors = loadSelectors(module);
  const context = await launchBrowser(opts);
  const stamp = timestamp();
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

    if (opts.headed) {
      await prompt(`Publishing ${opts.module} ${opts.version} to ${url}\nLog in if needed and open the "new version / upload" form for this add-on, then press Enter… `);
    }

    const beforeShot = path.join(artifactsDir(), `upload-${opts.module}-${opts.version}-before-submit.png`);
    await fillFirst(page, selectors.fileInput, async (loc) => loc.setInputFiles(zipPath), 'file upload');
    await fillFirst(page, selectors.versionInput, async (loc) => { await loc.click(); await loc.fill(opts.version); }, 'version');
    if (notes) {
      await fillFirst(page, selectors.notesInput, async (loc) => { await loc.click(); await loc.fill(notes); }, 'changelog/notes');
    }
    await page.screenshot({ path: beforeShot, fullPage: true });
    process.stdout.write(`Filled form (verify compatible-version checkboxes by hand). Screenshot: ${beforeShot}\n`);

    const confirmation = await prompt(`Type exactly: PUBLISH ${opts.module} ${opts.version}  (anything else aborts) `);
    if (confirmation !== `PUBLISH ${opts.module} ${opts.version}`) {
      process.stdout.write('Aborted before submit. Nothing was uploaded.\n');
      return 3;
    }

    let submitted = await fillFirst(page, selectors.submitButton, async (loc) => loc.click({ timeout: 10000 }), 'submit button');
    if (!submitted) {
      submitted = await fillFirst(
        page,
        'button:has-text("Upload"), button:has-text("Publish"), button:has-text("Save"), input[type="submit"], input[type="button"][value*="pload" i], input[type="button"][value*="ublish" i]',
        async (loc) => loc.click({ timeout: 10000 }),
        'submit button (text search)'
      );
    }
    if (!submitted) throw new Error('Could not find a submit button. Re-run --probe (by a human) and calibrate selectors.json.');

    await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const afterShot = path.join(artifactsDir(), `upload-${opts.module}-${opts.version}-after-submit.png`);
    await page.screenshot({ path: afterShot, fullPage: true });

    const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
    const successHeuristic = bodyText.includes(opts.version) || page.url() !== url;
    const result = {
      module: opts.module,
      version: opts.version,
      zip: zipPath,
      zipSha256,
      targetUrl: url,
      finalUrl: page.url(),
      successHeuristic,
      screenshots: { beforeSubmit: beforeShot, afterSubmit: afterShot },
      submittedAt: new Date().toISOString(),
    };
    const resultFile = path.join(artifactsDir(), `upload-${opts.module}-${opts.version}-${stamp}-result.json`);
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
    process.stdout.write(
      `Submitted. Heuristic success: ${successHeuristic}. Verify in the browser / on the registry page.\n` +
      `Result log: ${resultFile}\n`
    );
    return successHeuristic ? 0 : 1;
  } finally {
    await context.close();
  }
}

if (require.main === module) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => {
      process.stderr.write(`upload: ${err.message}\n`);
      process.exitCode = 2;
    }
  );
}

module.exports = {
  parseArgs,
  assertVersion,
  sha256File,
  stateDir,
  defaultAuthorizationFile,
  loadAuthorization,
  validateAuthorization,
  consumeNonce,
  resolveModule,
  registryUrlFor,
  loadSelectors,
  dumpForms,
  main,
  USAGE,
};
