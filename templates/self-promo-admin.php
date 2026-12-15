<?php
// Managed by litecart-addons-meta (templates/self-promo-admin.php).
// Do not edit by hand — change the template there and re-run
// scripts/sync-templates.js. Renders the consistent admin footer:
// Developed by Chris Grimmett <github project> <https://grimtech.net> <chris@grimtech.net>

if (!function_exists('grimtech_self_promo_html')) {
    function grimtech_self_promo_html(): string
    {
        return 'Developed by <a href="{{GITHUB_URL}}" target="_blank" rel="noopener">Chris Grimmett</a>'
            . ' · <a href="{{GITHUB_URL}}" target="_blank" rel="noopener">GitHub project</a>'
            . ' · <a href="https://grimtech.net" target="_blank" rel="noopener">https://grimtech.net</a>'
            . ' · <a href="mailto:chris@grimtech.net">chris@grimtech.net</a>';
    }
}
