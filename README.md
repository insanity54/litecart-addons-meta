# litecart-addons-meta

Shared logic for the Grimtech LiteCart add-on modules:

- [`litecart-postage`](https://github.com/insanity54/litecart-postage) — USPS First-Class Mail shipping module
- [`litecart-agent-seo`](https://github.com/insanity54/litecart-agent-seo) — SEO / LLM / agent discovery add-on
- [`litecart-shippo`](https://github.com/insanity54/litecart-shippo) — Shippo shipping integration

The goal is to keep logic DRY that is used in several modules, so it never has to be replicated again when a new module is created. Per-module settings (repo path, GitHub slug, registry id/slug, sync targets, per-module exceptions) live in [`modules.json`](modules.json).

## What lives here

| Path | Purpose |
|------|---------|
| `AGENTS.md` | Guidance for coding agents, including the upload-script authorization rule. |
| `modules.json` | Per-module config: sibling repo path, GitHub slug, registry id/slug/selectors, sync targets. |
| `templates/self-promo-readme.md` | Canonical "About the author" block kept in-sync in every module's `README.md` (creator credit, donation links, paid one-on-one e-mail support offer, issue tracker / discussions pointer). |
| `templates/self-promo-admin.php` | Canonical admin footer snippet: "Developed by Chris Grimmett · GitHub project · https://grimtech.net · chris@grimtech.net". |
| `templates/FUNDING.yml` | Canonical GitHub funding links. |
| `scripts/sync-templates.js` | Renders the templates into module repos. Dry-run by default; `--apply` writes, `--check` fails on drift. |
| `scripts/upload.js` | Browser automation to publish a release zip to the LiteCart add-on registry (no API exists). Human-run only; requires a one-time manager authorization. |
| `templates/upload-authorization.example.json` | Shape of the one-time authorization file a manager issues before a publish. |
| `selectors.example.json` | Starting registry-form selectors; copy to `selectors.json` once calibrated with `--probe`. |
| `tests/` | `node:test` suites for template rendering, sync, and upload authorization. |
| `website/` | Static site for GitHub Pages at `litecart-plugins.grimtech.net` (Bootstrap only, no custom CSS). |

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

## Setup

```sh
npm install
npm run check
```

Browser modes of the upload script (humans only, see below) additionally need the Chromium binary:

```sh
npx playwright install chromium
```

## Syncing the self-promo block

Preview what would change in every module (nothing is written):

```sh
node scripts/sync-templates.js
node scripts/sync-templates.js --check   # exit 1 if any module has drifted
```

Apply to one module, or to all configured modules:

```sh
node scripts/sync-templates.js --module litecart-shippo --apply
node scripts/sync-templates.js --apply
```

The script manages delimited blocks/files only: it replaces or appends the README block between the `GRIMTECH SELF-PROMO` markers, writes the rendered admin snippet (`includes/grimtech/self_promo.php`, or under `public_html/` for Shippo) and `.github/FUNDING.yml`, and warns — but never deletes — hand-written author sections left outside the block (e.g. Shippo's old "Created by" section). Remove those by hand after the first apply.

Wiring the admin footer into a module is a one-liner per admin surface (the script writes the snippet file; call sites stay in the module repo):

- Admin app page:

  ```php
  <?php require_once __DIR__ . '/../../includes/grimtech/self_promo.php'; ?>
  <p class="text-muted small"><?php echo grimtech_self_promo_html(); ?></p>
  ```

- Shipping/payment module with no admin app of its own: require the snippet and append to `$this->description` so it renders in Admin → Modules:

  ```php
  $this->description .= '<br><br><small>' . grimtech_self_promo_html() . '</small>';
  ```

`litecart-agent-seo` intentionally has no admin UI and no `.github/` directory, so both targets are disabled for it in `modules.json`. Add future modules there instead of copying templates.

## Releasing a module to the LiteCart registry

> **Authorization rule:** coding agents must never run `scripts/upload.js` in a mode that launches a browser, and must never create or reuse an authorization file. The only agent-safe mode is `--dry-run`. Publishing is a human workflow gated by a one-time, manager-issued authorization bound to the exact module, version, and zip.

1. Build the release zip with the module's own tooling (e.g. Shippo's `tools/release.sh --dry-run`); this repo does not build zips.
2. Preview and get the zip's sha256 (launches nothing):

   ```sh
   node scripts/upload.js --module litecart-postage --version 1.2.3 --zip ./litecart-postage-v1.2.3.zip --dry-run
   ```

3. A human manager writes the authorization file (default `~/.config/litecart-addons-meta/upload-authorization.json`; see `templates/upload-authorization.example.json`) with that module, version, sha256, a fresh nonce (`openssl rand -hex 16`), and an expiry within 24 hours.
4. A human runs the publish (same command without `--dry-run`). The script verifies the authorization and consumes the nonce before launching the browser, then pauses for manual login/navigation, fills the zip/version/notes, screenshots the form, and requires typing `PUBLISH litecart-postage 1.2.3` before submitting. Screenshots and a result log land in `artifacts/` (git-ignored).
5. If the registry form has changed, a human instead runs with `--probe`: the script dumps the form fields (values redacted) to `artifacts/probe-*.json` so selectors can be calibrated into `selectors.json` or per-module `registry.selectors` in `modules.json`. A probe submits nothing, but still requires a fresh one-time authorization.

## Development

```sh
npm run check   # node --check on all scripts + node --test
```

Templates are the source of truth: edit `templates/`, run `npm run check`, then `node scripts/sync-templates.js --apply` and commit in each affected module repo. Never hand-edit rendered copies.

<!-- BEGIN GRIMTECH SELF-PROMO (managed by litecart-addons-meta — edit templates/self-promo-readme.md there, then run scripts/sync-templates.js) -->
## About the author

Developed by **Chris Grimmett** ([GitHub](https://github.com/insanity54/litecart-addons-meta)) · [grimtech.net](https://grimtech.net) · [chris@grimtech.net](mailto:chris@grimtech.net)

This add-on is freely provided to help fellow small business owners set up a shop. If it has helped you, please consider a donation:

- [PayPal](https://www.paypal.com/paypalme/djcrispy)
- [Liberapay](https://liberapay.com/insanity54/)
- [Bitcoin (BTCPay)](https://btcpayserver.grimtech.net/api/v1/invoices?storeId=4DAiqBz5H3BPi7Ye4r1iMkRE36kPPqU3JmAmSnm6WjZd&currency=USD)

**Paid support:** one-on-one e-mail support is available for hire — write to [chris@grimtech.net](mailto:chris@grimtech.net) for rates and availability or visit [https://shop.grimtech.net/support-services-c-5/technical-support-via-e-mail-p-9](https://shop.grimtech.net/support-services-c-5/technical-support-via-e-mail-p-9) for direct technical support options.

**Questions & bug reports:** please use the [issue tracker](https://github.com/insanity54/litecart-addons-meta/issues) or [GitHub Discussions](https://github.com/insanity54/litecart-addons-meta/discussions) in this repository so others can benefit from the answer. E-mail is best reserved for paid support enquiries.
<!-- END GRIMTECH SELF-PROMO -->
