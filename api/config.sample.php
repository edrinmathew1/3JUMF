<?php
defined('UMF_APP') or exit; // config can't be run on its own
/**
 * 3JUMF form backend — configuration TEMPLATE.
 *
 * 1. Copy this file to  api/config.php  ON THE SERVER (never commit config.php; it is in .gitignore).
 * 2. Fill in every value marked CHANGE.
 * Better still: put config.php OUTSIDE the web root (e.g. /home/USER/umf-private/config.php)
 * and set its path in the UMF_CONFIG environment variable or in api/send.php.
 */
return [

    // Sites allowed to post to the forms (scheme + host, no trailing slash). CHANGE
    'allowed_origins' => [
        'https://www.example.org',
        'https://example.org',
    ],

    // Long random secret used to sign form tokens. CHANGE to 64+ random characters.
    // Generate one with:  php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
    'secret' => 'CHANGE_ME_TO_A_LONG_RANDOM_SECRET',

    // Private folder for rate-limit data, logs and newsletter sign-ups.
    // MUST NOT be publicly reachable. Best: outside public_html. CHANGE if needed.
    'storage_dir' => dirname(__DIR__, 2) . '/umf-private',

    // Set to 'cloudflare' ONLY if the site sits behind Cloudflare; otherwise keep null.
    'trust_proxy' => null,

    'mail' => [
        // 'smtp' (recommended) | 'mail' (PHP mail()) | 'file' (writes .eml files to storage — for testing)
        'transport'  => 'smtp',
        'host'       => 'mail.example.org',      // CHANGE: your host's SMTP server
        'port'       => 587,                     // 587 = STARTTLS, 465 = SSL
        'secure'     => 'tls',                   // 'tls' for 587, 'ssl' for 465
        'username'   => 'no-reply@example.org',  // CHANGE
        'password'   => 'CHANGE_ME',             // CHANGE (the mailbox password)
        'from_email' => 'no-reply@example.org',  // CHANGE: must be a mailbox on YOUR domain (SPF/DKIM)
        'from_name'  => '3J United Mission Federation',
    ],

    // Where each form's submissions go. CHANGE
    'recipients' => [
        'contact'    => ['info@example.org'],
        'careers'    => ['careers@example.org'],
        'newsletter' => ['info@example.org'],
    ],

    // Send a short "we received your message" email to the visitor.
    // It never repeats what they typed, so it can't be abused to relay spam.
    'auto_reply' => true,

    // Rate limits: list of [max requests, per seconds]. Applied per visitor (IP; IPv6 per /64 network).
    'limits' => [
        'token'      => [[30, 600]],                // form tokens fetched
        'contact'    => [[5, 600], [20, 86400]],
        'careers'    => [[3, 3600], [6, 86400]],
        'newsletter' => [[3, 3600], [10, 86400]],
        'global'     => [[200, 3600]],              // all forms, all visitors together
        'reply_to'   => [[1, 3600], [3, 86400]],    // auto-replies to the same email address
    ],

    // Form tokens: minimum seconds between loading the form and sending (bots are instant), and max age.
    'token_min_age' => 3,
    'token_max_age' => 7200,

    // CV upload
    'cv_max_bytes' => 5 * 1024 * 1024,

    // Check that the email's domain can receive mail (DNS MX lookup). Slightly slower; recommended.
    'check_mx' => true,
];
