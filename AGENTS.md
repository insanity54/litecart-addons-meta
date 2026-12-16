# AGENTS.md

Guidance for coding agents working in this repository.

## Project overview

This is a meta-repository holding logic shared across the Grimtech LiteCart
add-on modules, so it is never replicated per-module:

| Module | Repo (sibling dir) | GitHub | Admin surface |
|--------|--------------------|--------|---------------|
| USPS First-Class shipping | `../litecart-postage` | `insanity54/litecart-postage` | module settings/description |
| SEO / LLM / agent discovery | `../litecart-agent-seo` | `insanity54/litecart-agent-seo` | none, by design |
| Shippo shipping | `../litecart-shippo` | `insanity54/litecart-shippo` | dedicated `admin/shippo.app/` |

Shared pieces: (1) browser-automation release upload to the LiteCart add-on
registry, (2) the canonical README self-promo block, (3) the canonical admin
self-promo footer, (4) `FUNDING.yml`.

## Hard rule: the upload script

`scripts/upload.js` publishes releases to litecart.net by driving a real
browser. **Coding agents must never run it in any mode that launches a
browser** (publish or `--probe`), and must never create, edit, or reuse an
authorization file or browser profile. The only agent-safe mode is
`--dry-run` (validates args/zip, prints the zip sha256, launches nothing) —
and even that only when asked.

Publishing is a human workflow:

1. Build the release zip with the module's own tooling (e.g. Shippo's
   `tools/release.sh --dry-run`); this repo does not build zips.
2. A human manager issues a one-time authorization file bound to
   module + version + zip sha256 + expiry (≤24h) + single-use nonce
   (`templates/upload-authorization.example.json`; default location
   `~/.config/litecart-addons-meta/upload-authorization.json`).
   `node scripts/upload.js … --dry-run` prints the sha256 to put in it.
3. A human runs the publish command. The script verifies and *consumes*
   the nonce before launching the browser, pauses for manual login and
   form navigation, fills zip/version/notes, screenshots, and requires a
   typed `PUBLISH <module> <version>` confirmation before submitting.
4. First run against a changed registry form: the human runs `--probe`
   to dump form fields to `artifacts/probe-*.json`, then calibrates
   `selectors.json` (committed) or per-module `registry.selectors` in
   `modules.json`.

## Templates and syncing

Source of truth lives in `templates/`; never hand-edit rendered copies in
module repos.

- `templates/self-promo-readme.md` — "About the author" block (creator,
  donation links, paid one-on-one e-mail support, issue tracker /
  discussions pointer) delimited by `GRIMTECH SELF-PROMO` markers.
- `templates/self-promo-admin.php` — renders `grimtech_self_promo_html()`:
  "Developed by Chris Grimmett · GitHub project · https://grimtech.net ·
  chris@grimtech.net".
- `templates/FUNDING.yml` — GitHub funding links.

`scripts/sync-templates.js` renders these per module (placeholders
`{{GITHUB_URL}}`, `{{ISSUES_URL}}`, `{{DISCUSSIONS_URL}}`, `{{MODULE_NAME}}`
from `modules.json`). It is dry-run by default; `--apply` writes,
`--check` exits non-zero when anything differs. It replaces/appends the
README block between markers and writes the admin snippet/FUNDING files,
but never patches PHP call sites and never deletes hand-written prose —
it warns when a legacy author section remains outside the block.

Wiring the admin footer into a module is a one-liner per surface:

- Admin app page: wrap the snippet in `<p class="text-muted small">…</p>`
  after `require_once` on the rendered `self_promo.php`.
- Shipping/payment module (no own admin app): require the snippet at the
  top of the module file and append to `$this->description`:
  `'<br><br><small>' . grimtech_self_promo_html() . '</small>'`
  (renders in Admin → Modules list/edit).

Per-module exceptions are configured in `modules.json` (`sync` section):
`litecart-agent-seo` has no admin UI (`adminFooter: null`) and no
`.github/` (`funding: false`). Add new modules there — repo path, GitHub
slug, registry id/slug, sync targets — rather than copying templates.

## Repository layout

```
litecart-addons-meta/
├── AGENTS.md                  # this file
├── README.md
├── modules.json               # per-module config (paths, GitHub, registry, sync)
├── package.json               # node >=18; playwright is a devDependency
├── templates/
│   ├── self-promo-readme.md
│   ├── self-promo-admin.php
│   ├── FUNDING.yml
│   └── upload-authorization.example.json
├── selectors.example.json     # copy to selectors.json once calibrated by --probe
├── scripts/
│   ├── lib/shared.js          # module loading, template rendering, README blocks
│   ├── sync-templates.js
│   └── upload.js
└── tests/                     # node:test suites for shared/sync/upload logic
```

## Commands

```sh
npm run check                                             # syntax + unit tests
node scripts/sync-templates.js                            # dry-run preview for all modules
node scripts/sync-templates.js --check                    # CI: exit 1 if modules drift
node scripts/sync-templates.js --module litecart-shippo --apply
node scripts/upload.js --module litecart-postage --version 1.2.3 --zip <path> --dry-run
```

Browser modes additionally need `npm install && npx playwright install chromium`
(humans only — see the hard rule above). Browser profile, used-nonce log,
authorization files, and `artifacts/` (screenshots, probe dumps, result
logs) all live outside the repo or are git-ignored; never commit them.
Probe dumps redact field values, but treat `artifacts/` as sensitive anyway.

## Website

`website/index.html` is a Bootstrap-only static site served from GitHub Pages at
`litecart-plugins.grimtech.net`. It announces why these LiteCart plugins are
free (small-business margin preservation) and lists each plugin with a direct
ZIP download from the GitHub repo main branch plus an octocat icon linking to
each repository.

- No custom CSS file; only Bootstrap 5 classes and Bootstrap Icons from CDN.
- Keep it restrained per `no-slop-ui`: no gradients, glassmorphism, pill
  buttons, or decorative flourishes. Cards are plain Bootstrap cards.
- Deployment: push to the GitHub repo, enable GitHub Pages (source branch
  `main`), add custom domain `litecart-plugins.grimtech.net`, and ensure
  DNS has an A record pointing at GitHub Pages IPs.

## Conventions

- Keep shared text/code only here; modules receive rendered copies.
- Template changes: edit `templates/`, run `npm run check`, then sync + commit in each module repo.
- Do not add secrets, credentials, authorization files, or browser profiles to this repo.
- `--dry-run` output is the contract between agents and the human manager preparing an authorization.
