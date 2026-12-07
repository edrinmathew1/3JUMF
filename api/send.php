<?php
/**
 * 3J United Mission Federation — form endpoint (contact, careers, newsletter).
 *
 *   GET  api/send.php?action=token   -> { ok, token }       (signed, single-use form token)
 *   POST api/send.php                -> { ok, message } | { ok:false, code, message, errors? }
 *
 * Layers of protection, in order:
 *   method + size limits -> same-origin check -> per-IP & global rate limits -> honeypot
 *   -> signed single-use token (also blocks too-fast bots) -> strict validation & cleaning
 *   -> content-checked CV -> mail with every value escaped; visitor input never reaches mail headers
 */
declare(strict_types=1);

namespace UMF;

ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

\define('UMF_APP', true);
require __DIR__ . '/lib/core.php';

/* ---------- configuration ---------- */
$configPath = getenv('UMF_CONFIG') ?: __DIR__ . '/config.php';
if (!is_file($configPath)) {
    respond(503, ['ok' => false, 'code' => 'not_configured', 'message' => 'The form is not set up yet. Please try again later.']);
}
$cfg = require $configPath;
if (!is_array($cfg) || strlen((string) ($cfg['secret'] ?? '')) < 32 || str_contains((string) $cfg['secret'], 'CHANGE_ME')) {
    error_log('UMF: config.php missing a proper secret');
    respond(503, ['ok' => false, 'code' => 'not_configured', 'message' => 'The form is not set up yet. Please try again later.']);
}

try {
    $store = new Store((string) $cfg['storage_dir']);
    ini_set('error_log', $store->path('logs/php-errors.log'));
} catch (\Throwable $e) {
    error_log('UMF: ' . $e->getMessage());
    respond(503, ['ok' => false, 'code' => 'unavailable', 'message' => 'The form is temporarily unavailable. Please try again later.']);
}

$secret = (string) $cfg['secret'];
$limits = $cfg['limits'] ?? [];
$rl = new RateLimiter($store, $secret);
$tokens = new Tokens($secret, $rl);
$client = client_key(client_ip($cfg['trust_proxy'] ?? null), $secret);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

/* ---------- same-origin check ---------- */
$checkOrigin = static function () use ($cfg): void {
    $allowed = array_map(static fn($o) => rtrim(strtolower((string) $o), '/'), $cfg['allowed_origins'] ?? []);
    $origin = strtolower(rtrim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''), '/'));
    if ($origin === '' && !empty($_SERVER['HTTP_REFERER'])) {
        $p = parse_url((string) $_SERVER['HTTP_REFERER']);
        if (!empty($p['scheme']) && !empty($p['host'])) {
            $origin = strtolower($p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : ''));
        }
    }
    if (!in_array($origin, $allowed, true)) {
        throw new HttpError(403, 'origin', 'This form can only be sent from our website.');
    }
    // Browsers also say where a request comes from; reject cross-site ones outright
    $site = $_SERVER['HTTP_SEC_FETCH_SITE'] ?? '';
    if ($site !== '' && !in_array($site, ['same-origin', 'none'], true)) {
        throw new HttpError(403, 'origin', 'This form can only be sent from our website.');
    }
};

$tooMany = static function (int $wait): HttpError {
    $mins = max(1, (int) ceil($wait / 60));
    return new HttpError(429, 'rate_limited',
        "Too many attempts. Please try again in $mins minute" . ($mins === 1 ? '' : 's') . '.', [], $wait);
};

try {
    /* ---------- token request ---------- */
    if ($method === 'GET' && ($_GET['action'] ?? '') === 'token') {
        $checkOrigin();
        if ($wait = $rl->hit('token', $client, $limits['token'] ?? [[30, 600]])) {
            throw $tooMany($wait);
        }
        respond(200, ['ok' => true, 'token' => $tokens->issue($client)]);
    }

    if ($method !== 'POST') {
        throw new HttpError(405, 'method', 'Method not allowed.');
    }

    /* ---------- size guard (before PHP's own limits kick in) ---------- */
    $maxCv = (int) ($cfg['cv_max_bytes'] ?? 5 * 1024 * 1024);
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > $maxCv + 256 * 1024) {
        throw new HttpError(413, 'too_large', 'The upload is too large. CVs must be under ' . round($maxCv / 1048576) . ' MB.');
    }
    if ($len > 0 && empty($_POST) && empty($_FILES)) {
        // post_max_size exceeded: PHP silently drops the body
        throw new HttpError(413, 'too_large', 'The upload is too large. CVs must be under ' . round($maxCv / 1048576) . ' MB.');
    }

    $checkOrigin();

    $form = is_string($_POST['form'] ?? null) ? $_POST['form'] : '';
    if (!in_array($form, ['contact', 'careers', 'newsletter', 'ngo-connect'], true)) {
        throw new HttpError(400, 'bad_request', 'Unknown form.');
    }

    /* ---------- rate limits (checked before any heavy work) ---------- */
    if ($wait = $rl->hit('global', 'all', $limits['global'] ?? [], false)) {
        $store->log('global_limit', ['form' => $form]);
        throw new HttpError(429, 'busy', 'We are receiving a lot of messages right now. Please try again shortly.', [], $wait);
    }
    $formLimits = $limits[$form] ?? ($form === 'ngo-connect' ? ($limits['contact'] ?? [[5, 600]]) : [[5, 600]]);
    if ($wait = $rl->hit('form:' . $form, $client, $formLimits)) {
        $store->log('rate_limited', ['form' => $form, 'client' => substr($client, 0, 12)]);
        throw $tooMany($wait);
    }

    /* ---------- honeypot: bots fill hidden fields. Pretend success, send nothing. ---------- */
    if (trim((string) ($_POST['company_website'] ?? '')) !== '') {
        $store->log('honeypot', ['form' => $form, 'client' => substr($client, 0, 12)]);
        respond(200, ['ok' => true, 'message' => 'Thank you, your message has been sent.']);
    }

    /* ---------- token ---------- */
    $tokens->verify(
        is_string($_POST['_token'] ?? null) ? $_POST['_token'] : '',
        $client,
        (int) ($cfg['token_min_age'] ?? 3),
        (int) ($cfg['token_max_age'] ?? 7200)
    );

    /* ---------- validate ---------- */
    $in = new Input($_POST);
    $name = $in->name();
    $email = $in->email('email', (bool) ($cfg['check_mx'] ?? false));
    $in->consent();
    $rows = [];
    $attach = [];

    switch ($form) {
        case 'contact':
            $phone = $in->phone();
            $interest = $in->choice('interest', ['General enquiry', 'Volunteer', 'Partner', 'NGO Connect', 'Membership', 'Careers'], 'General enquiry');
            $message = $in->message();
            $rows = ['Name' => $name, 'Email' => $email, 'Phone' => $phone, 'Interested in' => $interest, 'Message' => $message];
            $subject = "Website enquiry ($interest) from $name";
            $title = 'New enquiry from the website';
            break;

        case 'ngo-connect':
            $orgName = $in->text('org_name', 'organisation name', 2, 120);
            $regType = $in->choice('reg_type', ['Trust', 'Society', 'Section 8 company', 'Other']);
            $regNumber = $in->text('reg_number', 'registration number', 2, 80);
            $location = $in->text('location', 'city and state', 2, 120);
            $phone = $in->phone('phone', true);
            $website = $in->url('website');
            $focusArea = $in->choice('focus_area', ['Community outreach', 'Education support', 'Health & wellbeing', 'Livelihoods', 'Other']);
            $projectTitle = $in->text('project_title', 'project title', 3, 150);
            $summary = $in->message('summary', 10, 1000);
            $beneficiaries = $in->positiveInt('beneficiaries', 1, 100000000);
            $timeline = $in->choice('timeline', ['under 3 months', '3-6 months', '6-12 months', '12+ months']);
            $docsUrl = $in->url('docs_url');
            $budget = $in->choice('budget', ['₹1 – 5 Lakh', '₹5 – 10 Lakh', '₹10 – 25 Lakh', '₹25 – 50 Lakh', '₹50 Lakh – 1 Crore', 'Above ₹1 Cr (discuss)']);
            $rows = [
                'Organisation name' => $orgName,
                'Registration type' => $regType,
                'Registration number' => $regNumber,
                'City & State' => $location,
                'Contact person' => $name,
                'Email' => $email,
                'Phone' => $phone,
                'Website' => $website,
                'Focus area' => $focusArea,
                'Project title' => $projectTitle,
                'Project summary' => $summary,
                'People expected to benefit' => $beneficiaries,
                'Expected timeline' => $timeline,
                'Supporting documents' => $docsUrl,
                'Budget needed' => $budget,
            ];
            $subject = "NGO Connect request ($budget): $projectTitle — $orgName";
            $title = 'New NGO Connect request';
            break;

        case 'careers':
            $phone = $in->phone();
            $role = $in->choice('role', ['Programme coordinator', 'Volunteer lead', 'Communications associate', 'Volunteer', 'Other']);
            $message = $in->message('message', 5, 3000);
            if (!$in->errors) {
                $cv = check_cv($_FILES['cv'] ?? null, $maxCv, $name, $in->errors);
                if ($cv) $attach[] = $cv;
            }
            $rows = ['Name' => $name, 'Email' => $email, 'Phone' => $phone, 'Applying for' => $role, 'Why they want to join' => $message, 'CV' => $attach ? $attach[0]['name'] . ' (attached)' : ''];
            $subject = "Job application: $role, $name";
            $title = 'New application from the careers page';
            break;

        default: // newsletter
            $rows = ['Name' => $name, 'Email' => $email];
            $subject = "Newsletter sign-up: $name";
            $title = 'New newsletter sign-up';
    }

    if ($in->errors) {
        throw new HttpError(422, 'invalid', 'Please fix the highlighted fields.', $in->errors);
    }

    /* ---------- deliver ---------- */
    $mailer = new Mailer($cfg['mail'] ?? [], $store);
    $rcptList = $cfg['recipients'][$form] ?? ($form === 'ngo-connect' ? ($cfg['recipients']['contact'] ?? []) : []);
    $to = array_values(array_filter((array) $rcptList, static fn($a) => filter_var($a, FILTER_VALIDATE_EMAIL)));
    if (!$to) {
        throw new \RuntimeException("No recipient configured for $form");
    }

    $isNew = true;
    if ($form === 'newsletter') {
        $isNew = add_subscriber($store, $name, $email);
    }
    if ($isNew) {
        [$html, $text] = render_rows($title, $rows);
        $mailer->send($to, $subject, $html, $text, ['email' => $email, 'name' => $name], $attach);
    }
    $rl->hit('global', 'all', $limits['global'] ?? []);

    /* ---------- auto-reply (never repeats what the visitor typed, so it can't relay spam) ---------- */
    if (!empty($cfg['auto_reply']) && $isNew && $rl->hit('reply', strtolower($email), $limits['reply_to'] ?? [[1, 3600]]) === 0) {
        $first = explode(' ', $name)[0];
        $lines = [
            'contact'     => 'Thank you for contacting 3J United Mission Federation. We have received your message and the right person will reply soon.',
            'careers'     => 'Thank you for applying to 3J United Mission Federation. We have received your application and will be in touch if there is a suitable role.',
            'newsletter'  => 'Thank you for subscribing to news from 3J United Mission Federation.',
            'ngo-connect' => 'Thank you for submitting your NGO Connect request to 3J United Mission Federation. We have received your details and will get back to you within [10] working days.',
        ];
        $body = 'Hello ' . $first . ",\n\n" . $lines[$form] . "\n\nWarm regards,\n3J United Mission Federation\n\n(This is an automatic reply. If you did not fill in a form on our website, you can ignore this email.)";
        $html = '<div style="font-family:Arial,sans-serif;font-size:15px;color:#13215A;line-height:1.6">' . nl2br(e($body)) . '</div>';
        try {
            $mailer->send([$email], 'We received your message, 3J United Mission Federation', $html, $body);
        } catch (\Throwable $e) {
            $store->log('autoreply_failed', ['form' => $form, 'err' => substr($e->getMessage(), 0, 200)]);
        }
    }

    $store->log('sent', ['form' => $form, 'client' => substr($client, 0, 12), 'new' => $isNew]);
    $rl->sweep();

    $done = [
        'contact'     => 'Thank you, your message has been sent. We will reply soon.',
        'careers'     => 'Thank you, your application has been sent. We will be in touch.',
        'newsletter'  => $isNew ? 'Thank you for subscribing!' : 'You are already subscribed. Thank you!',
        'ngo-connect' => "Thank you. Your request has been received. We'll get back to you within [10] working days.",
    ];
    respond(200, ['ok' => true, 'message' => $done[$form]]);

} catch (HttpError $e) {
    $body = ['ok' => false, 'code' => $e->errCode, 'message' => $e->getMessage()];
    if ($e->fields) $body['errors'] = $e->fields;
    $headers = $e->retryAfter ? ['Retry-After' => (string) $e->retryAfter] : [];
    if ($e->status === 405) $headers['Allow'] = 'GET, POST';
    respond($e->status, $body, $headers);
} catch (\Throwable $e) {
    // Never leak internals to the visitor
    if (isset($store)) {
        $store->log('error', ['msg' => substr($e->getMessage(), 0, 300)]);
    }
    error_log('UMF: ' . $e->getMessage());
    respond(500, ['ok' => false, 'code' => 'server', 'message' => 'Sorry, something went wrong on our side. Please try again later.']);
}
