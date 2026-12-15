'use strict';

const fs = require('node:fs');
const path = require('node:path');

const META_ROOT = path.resolve(__dirname, '..', '..');

const README_BEGIN = '<!-- BEGIN GRIMTECH SELF-PROMO';
const README_END = '<!-- END GRIMTECH SELF-PROMO -->';

function loadModules() {
  const raw = fs.readFileSync(path.join(META_ROOT, 'modules.json'), 'utf8');
  const parsed = JSON.parse(raw);
  const modules = {};
  for (const [name, cfg] of Object.entries(parsed.modules || {})) {
    modules[name] = enrichModule(name, cfg);
  }
  return modules;
}

function enrichModule(name, cfg) {
  if (!cfg || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cfg.github || '')) {
    throw new Error(`modules.json: module "${name}" has an invalid "github" slug`);
  }
  const githubUrl = `https://github.com/${cfg.github}`;
  return {
    ...cfg,
    name,
    repoPath: path.resolve(META_ROOT, cfg.repo),
    githubUrl,
    issuesUrl: `${githubUrl}/issues`,
    discussionsUrl: `${githubUrl}/discussions`,
  };
}

function templateVars(module) {
  return {
    GITHUB_URL: module.githubUrl,
    ISSUES_URL: module.issuesUrl,
    DISCUSSIONS_URL: module.discussionsUrl,
    MODULE_NAME: module.name,
  };
}

/**
 * Render a template containing {{PLACEHOLDER}} tokens. Throws if a
 * placeholder has no value or if any placeholder remains afterwards,
 * so a half-rendered template can never be synced into a module.
 */
function renderTemplate(text, vars) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    if (!(key in vars) || vars[key] === undefined || vars[key] === null || vars[key] === '') {
      throw new Error(`No value for template placeholder {{${key}}}`);
    }
    return String(vars[key]);
  }).replace(/\{\{[^}]*\}\}/, (match) => {
    throw new Error(`Unrendered template placeholder remains: ${match}`);
  });
}

function readTemplate(relativePath) {
  return fs.readFileSync(path.join(META_ROOT, 'templates', relativePath), 'utf8');
}

function renderReadmeBlock(module) {
  return renderTemplate(readTemplate('self-promo-readme.md'), templateVars(module)).trim();
}

function renderAdminFooter(module) {
  return renderTemplate(readTemplate('self-promo-admin.php'), templateVars(module));
}

function renderFunding(module) {
  return renderTemplate(readTemplate('FUNDING.yml'), templateVars(module));
}

/**
 * Insert or replace the managed self-promo block in a README.
 * Returns { content, mode } where mode is 'replaced' or 'appended'.
 * Throws on mismatched markers so a hand-broken block is never
 * silently duplicated.
 */
function applyReadmeBlock(existing, block) {
  const beginIdx = existing.indexOf(README_BEGIN);
  const endIdx = existing.indexOf(README_END);

  if (beginIdx === -1 && endIdx === -1) {
    const separator = existing === '' || existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    return { content: `${existing}${separator}${block}\n`, mode: 'appended' };
  }

  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    throw new Error('README has mismatched GRIMTECH SELF-PROMO markers; fix them by hand first.');
  }

  const after = existing.slice(endIdx + README_END.length);
  return { content: `${existing.slice(0, beginIdx)}${block}${after}`, mode: 'replaced' };
}

module.exports = {
  META_ROOT,
  README_BEGIN,
  README_END,
  loadModules,
  enrichModule,
  templateVars,
  renderTemplate,
  readTemplate,
  renderReadmeBlock,
  renderAdminFooter,
  renderFunding,
  applyReadmeBlock,
};
