#!/usr/bin/env node
'use strict';

/**
 * Render the canonical templates (README self-promo block, admin
 * footer snippet, FUNDING.yml) into one or more module repos.
 *
 * Safe by default: without --apply this is a dry run and writes
 * nothing. --check exits non-zero if any target differs, for CI.
 *
 * This script updates managed artifacts only. For the admin footer it
 * writes the rendered snippet file; wiring it into a module's admin
 * pages (require + echo) is a one-line per-surface change left to the
 * module repo. See README.md for usage snippets.
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  META_ROOT,
  loadModules,
  renderReadmeBlock,
  renderAdminFooter,
  renderFunding,
  applyReadmeBlock,
} = require('./lib/shared');

const USAGE = `Usage: node scripts/sync-templates.js [options]

Options:
  --module <key>     Only sync this module (key from modules.json)
  --repo <path>      Override the module repo path (requires --module)
  --apply            Write changes (default is a dry run)
  --check            Exit 1 if any target differs from the templates
  --readme-only      Only sync README.md blocks
  --admin-only       Only sync admin footer snippets
  --funding-only     Only sync .github/FUNDING.yml
  --help             Show this help
`;

function parseArgs(argv) {
  const opts = { modules: [], apply: false, check: false, readmeOnly: false, adminOnly: false, fundingOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--module':
        opts.modules.push(argv[++i]);
        break;
      case '--repo':
        opts.repo = argv[++i];
        break;
      case '--apply':
        opts.apply = true;
        break;
      case '--check':
        opts.check = true;
        break;
      case '--readme-only':
        opts.readmeOnly = true;
        break;
      case '--admin-only':
        opts.adminOnly = true;
        break;
      case '--funding-only':
        opts.fundingOnly = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (opts.repo && opts.modules.length !== 1) {
    throw new Error('--repo requires exactly one --module');
  }
  return opts;
}

function planModule(module, opts) {
  const plans = [];
  const sync = module.sync || {};

  if (!opts.adminOnly && !opts.fundingOnly && sync.readme !== false) {
    const readmePath = path.join(module.repoPath, 'README.md');
    const existing = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
    const { content, mode } = applyReadmeBlock(existing, renderReadmeBlock(module));
    plans.push({
      module: module.name,
      path: readmePath,
      displayPath: path.relative(module.repoPath, readmePath),
      kind: 'README self-promo block',
      mode,
      desired: content,
      current: existing,
      warning: legacyPromoWarning(existing),
    });
  }

  if (!opts.readmeOnly && !opts.fundingOnly && sync.adminFooter) {
    const dest = path.join(module.repoPath, sync.adminFooter);
    plans.push({
      module: module.name,
      path: dest,
      displayPath: sync.adminFooter,
      kind: 'admin footer snippet',
      mode: 'file',
      desired: renderAdminFooter(module),
      current: fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null,
    });
  }

  if (!opts.readmeOnly && !opts.adminOnly && sync.funding) {
    const dest = path.join(module.repoPath, '.github', 'FUNDING.yml');
    plans.push({
      module: module.name,
      path: dest,
      displayPath: '.github/FUNDING.yml',
      kind: 'FUNDING.yml',
      mode: 'file',
      desired: renderFunding(module),
      current: fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null,
    });
  }

  return plans;
}

/**
 * Warn (never auto-delete) when a README still carries a hand-written
 * "Developed by / Created by" section outside the managed block.
 */
function legacyPromoWarning(readme) {
  const begin = readme.indexOf('<!-- BEGIN GRIMTECH SELF-PROMO');
  const outside = begin === -1 ? readme : readme.slice(0, begin);
  if (/Developed by Chris Grimmett|## Created by/.test(outside)) {
    return 'README still has a hand-written author/donation section outside the managed block — remove it by hand to avoid duplication.';
  }
  return null;
}

function describe(plan) {
  if (plan.current === null) return 'create';
  if (plan.current === plan.desired) return 'in sync';
  return plan.mode === 'appended' ? 'append block' : 'update';
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const all = loadModules();
  let selected;
  if (opts.modules.length > 0) {
    selected = opts.modules.map((key) => {
      const module = all[key];
      if (!module) throw new Error(`Unknown module "${key}" (see modules.json)`);
      if (opts.repo) module.repoPath = path.resolve(opts.repo);
      return module;
    });
  } else {
    selected = Object.values(all).filter((m) => fs.existsSync(m.repoPath));
  }

  if (selected.length === 0) {
    throw new Error('No module repos found (check "repo" paths in modules.json or pass --repo)');
  }

  const plans = selected.flatMap((m) => planModule(m, opts));
  const modeLabel = opts.check ? 'check' : opts.apply ? 'apply' : 'dry-run (pass --apply to write)';
  process.stdout.write(`sync-templates [${modeLabel}] — ${META_ROOT}\n`);

  let dirty = false;
  for (const plan of plans) {
    const status = describe(plan);
    if (status !== 'in sync') dirty = true;
    process.stdout.write(`  ${plan.module}: ${plan.kind} -> ${plan.displayPath}: ${status}\n`);
    if (plan.warning && status !== 'in sync') {
      process.stdout.write(`    warning: ${plan.warning}\n`);
    }
    if (opts.apply && status !== 'in sync') {
      fs.mkdirSync(path.dirname(plan.path), { recursive: true });
      fs.writeFileSync(plan.path, plan.desired);
    }
  }

  if (opts.check && dirty) {
    process.stdout.write('Out of sync. Run: node scripts/sync-templates.js --apply\n');
    return 1;
  }
  if (!dirty) process.stdout.write('Everything is in sync.\n');
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`sync-templates: ${err.message}\n`);
    process.exitCode = 2;
  }
}

module.exports = { parseArgs, planModule, legacyPromoWarning, describe, main };
