<?php
/*
 * DNA Express quote handler: server configuration TEMPLATE.
 *
 * On the host, copy this file to  dna-site/config.php  (OUTSIDE public_html), fill in the values there,
 * and set its permissions to 0600. config.php is never committed. Never paste the real values into chat.
 *
 * Generate the two random keys on the server, for example:
 *   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
 */
declare(strict_types=1);

return [
    // 64 hex chars each (32 random bytes). Rotate if ever exposed.
    'hmac_key' => '',
    'ip_salt' => '',

    // Cloudflare Turnstile (free account under DNA). Site key is public; the secret is not.
    'turnstile_sitekey' => '',
    'turnstile_secret' => '',
    'turnstile_verify_url' => 'https://challenges.cloudflare.com/turnstile/v0/siteverify',

    'allowed_origins' => ['https://dnaexpressllc.com', 'https://www.dnaexpressllc.com'],

    // Microsoft Graph, app-only. The Entra app has Mail.Send (application) limited to the one sender mailbox.
    'mail' => [
        'transport' => 'graph',
        'tenant_id' => '',
        'client_id' => '',
        'client_secret' => '',
        'sender' => 'web-forms@dnaexpressllc.com',
        'login_base' => 'https://login.microsoftonline.com',
        'graph_base' => 'https://graph.microsoft.com',
    ],

    'data_dir' => __DIR__ . '/var',

    'limits' => [
        'per_ip_hour' => 5,
        'site_day' => 50,
        'min_seconds' => 3,
        'token_ttl' => 7200,
    ],
];
