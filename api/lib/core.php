<?php
/**
 * 3JUMF form backend — core helpers.
 * Not reachable from the web (api/lib is blocked in .htaccess); included by api/send.php only.
 */
declare(strict_types=1);

namespace UMF;

// Only usable when loaded by api/send.php
if (!\defined('UMF_APP')) {
    http_response_code(404);
    exit;
}

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception as MailException;

require_once __DIR__ . '/PHPMailer/Exception.php';
require_once __DIR__ . '/PHPMailer/PHPMailer.php';
require_once __DIR__ . '/PHPMailer/SMTP.php';

final class HttpError extends \RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $errCode,
        string $message,
        public readonly array $fields = [],
        public readonly ?int $retryAfter = null
    ) {
        parent::__construct($message);
    }
}

/* ------------------------------------------------------------------ */
/* Output                                                              */
/* ------------------------------------------------------------------ */

function respond(int $status, array $body, array $headers = []): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    foreach ($headers as $k => $v) {
        header($k . ': ' . $v);
    }
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/* ------------------------------------------------------------------ */
/* Storage + logging (private folder, never web-reachable)             */
/* ------------------------------------------------------------------ */

final class Store
{
    public function __construct(private string $dir)
    {
        foreach (['', '/ratelimit', '/logs', '/outbox'] as $sub) {
            $d = $this->dir . $sub;
            if (!is_dir($d) && !@mkdir($d, 0700, true) && !is_dir($d)) {
                throw new \RuntimeException('Storage folder is not writable: ' . $d);
            }
        }
        // Belt and braces in case the folder ends up inside the web root
        $ht = $this->dir . '/.htaccess';
        if (!is_file($ht)) {
            @file_put_contents($ht, "Require all denied\nDeny from all\n");
        }
    }

    public function path(string $rel): string
    {
        return $this->dir . '/' . $rel;
    }

    public function log(string $event, array $ctx = []): void
    {
        $line = sprintf("%s\t%s\t%s\n", gmdate('c'), $event, json_encode($ctx, JSON_UNESCAPED_SLASHES));
        @file_put_contents($this->path('logs/app-' . gmdate('Y-m') . '.log'), $line, FILE_APPEND | LOCK_EX);
    }
}

/* ------------------------------------------------------------------ */
/* Client identity (privacy-friendly: only ever stored as a keyed hash) */
/* ------------------------------------------------------------------ */

function client_ip(?string $trustProxy): string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    if ($trustProxy === 'cloudflare' && !empty($_SERVER['HTTP_CF_CONNECTING_IP'])) {
        $cf = trim((string) $_SERVER['HTTP_CF_CONNECTING_IP']);
        if (filter_var($cf, FILTER_VALIDATE_IP)) {
            $ip = $cf;
        }
    }
    return $ip;
}

/** IPv4 as-is; IPv6 reduced to its /64 network so address rotation can't dodge limits. */
function client_key(string $ip, string $secret): string
{
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
        $bin = inet_pton($ip);
        $ip = bin2hex(substr($bin, 0, 8)) . '::/64';
    }
    return substr(hash_hmac('sha256', 'ip|' . $ip, $secret), 0, 32);
}

/* ------------------------------------------------------------------ */
/* Rate limiting — sliding window, file based, with locking            */
/* ------------------------------------------------------------------ */

final class RateLimiter
{
    public function __construct(private Store $store, private string $secret) {}

    /**
     * @param array<int,array{0:int,1:int}> $rules  [[max, seconds], ...]
     * @param bool $commit  record this hit (false = just check)
     * @return int  0 if allowed, else seconds until a slot frees up
     */
    public function hit(string $bucket, string $key, array $rules, bool $commit = true): int
    {
        if (!$rules) {
            return 0;
        }
        $id = hash_hmac('sha256', $bucket . '|' . $key, $this->secret);
        $file = $this->store->path('ratelimit/' . substr($id, 0, 40) . '.json');
        $fh = fopen($file, 'c+');
        if (!$fh) {
            return 0; // fail open on storage trouble rather than blocking real people; it is logged upstream
        }
        try {
            flock($fh, LOCK_EX);
            $raw = stream_get_contents($fh);
            $hits = $raw ? (json_decode($raw, true) ?: []) : [];
            $now = time();
            $longest = max(array_map(fn($r) => (int) $r[1], $rules));
            $hits = array_values(array_filter($hits, fn($t) => is_int($t) && $t > $now - $longest));

            foreach ($rules as [$max, $win]) {
                $inWindow = array_values(array_filter($hits, fn($t) => $t > $now - $win));
                if (count($inWindow) >= $max) {
                    sort($inWindow);
                    return max(1, $inWindow[count($inWindow) - $max] + $win - $now);
                }
            }
            if ($commit) {
                $hits[] = $now;
                ftruncate($fh, 0);
                rewind($fh);
                fwrite($fh, json_encode($hits));
            }
            return 0;
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    /** Occasionally delete stale rate-limit files. */
    public function sweep(int $olderThan = 172800): void
    {
        if (random_int(1, 100) !== 1) {
            return;
        }
        foreach (glob($this->store->path('ratelimit/*.json')) ?: [] as $f) {
            if (@filemtime($f) < time() - $olderThan) {
                @unlink($f);
            }
        }
    }
}

/* ------------------------------------------------------------------ */
/* Signed, single-use, time-limited form tokens                        */
/* ------------------------------------------------------------------ */

final class Tokens
{
    public function __construct(private string $secret, private RateLimiter $rl) {}

    public function issue(string $clientKey): string
    {
        $payload = time() . '.' . bin2hex(random_bytes(12));
        $sig = hash_hmac('sha256', $payload . '|' . $clientKey, $this->secret);
        return $payload . '.' . $sig;
    }

    /** @throws HttpError */
    public function verify(string $token, string $clientKey, int $minAge, int $maxAge): void
    {
        if (!preg_match('/^(\d{9,11})\.([a-f0-9]{24})\.([a-f0-9]{64})$/', $token, $m)) {
            throw new HttpError(403, 'token', 'Your session has expired. Please try again.');
        }
        [, $ts, $nonce, $sig] = $m;
        $expected = hash_hmac('sha256', $ts . '.' . $nonce . '|' . $clientKey, $this->secret);
        if (!hash_equals($expected, $sig)) {
            throw new HttpError(403, 'token', 'Your session has expired. Please try again.');
        }
        $age = time() - (int) $ts;
        if ($age > $maxAge || $age < -5) {
            throw new HttpError(403, 'token', 'Your session has expired. Please try again.');
        }
        if ($age < $minAge) {
            throw new HttpError(429, 'too_fast', 'Please wait a moment and try again.', [], $minAge - $age);
        }
        // single use: a nonce may be spent once
        if ($this->rl->hit('nonce', $nonce, [[1, $maxAge + 60]]) > 0) {
            throw new HttpError(403, 'token', 'This form was already sent. Please reload the page to send another.');
        }
    }
}

/* ------------------------------------------------------------------ */
/* Input cleaning + validation                                         */
/* ------------------------------------------------------------------ */

final class Input
{
    /** @var array<string,string> */
    public array $errors = [];

    public function __construct(private array $src) {}

    private function raw(string $k): string
    {
        $v = $this->src[$k] ?? '';
        return is_string($v) ? $v : '';
    }

    /** Valid UTF-8, no control characters, normalised whitespace. Single-line fields reject line breaks. */
    private function clean(string $v, bool $multiline): ?string
    {
        if (!mb_check_encoding($v, 'UTF-8')) {
            return null;
        }
        if (class_exists('Normalizer')) {
            $v = \Normalizer::normalize($v, \Normalizer::FORM_C) ?: $v;
        }
        $v = str_replace(["\r\n", "\r"], "\n", $v);
        if (!$multiline && str_contains($v, "\n")) {
            return null; // header-injection attempt or garbage
        }
        // strip C0/C1 controls (keep \n and \t in multiline), zero-width and bidi override characters
        $v = preg_replace('/[\x{0000}-\x{0008}\x{000B}\x{000C}\x{000E}-\x{001F}\x{007F}-\x{009F}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u', '', $v) ?? '';
        if ($multiline) {
            $v = preg_replace("/[ \t]+\n/", "\n", $v) ?? $v;
            $v = preg_replace("/\n{3,}/", "\n\n", $v) ?? $v;
        } else {
            $v = preg_replace('/\s+/u', ' ', $v) ?? $v;
        }
        return trim($v);
    }

    public function name(string $k = 'name', bool $required = true): string
    {
        $v = $this->clean($this->raw($k), false);
        if ($v === null) { $this->errors[$k] = 'Please use letters only.'; return ''; }
        if ($v === '') { if ($required) $this->errors[$k] = 'Please enter your name.'; return ''; }
        if (mb_strlen($v) < 2 || mb_strlen($v) > 80 || !preg_match("/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u", $v)) {
            $this->errors[$k] = 'Please enter a valid name (letters, spaces, . \' - only).';
            return '';
        }
        return $v;
    }

    public function email(string $k = 'email', bool $checkMx = false): string
    {
        $v = $this->clean($this->raw($k), false);
        $v = $v === null ? '' : mb_strtolower($v);
        if ($v === '' || strlen($v) > 254 || !filter_var($v, FILTER_VALIDATE_EMAIL)) {
            $this->errors[$k] = 'Please enter a valid email address.';
            return '';
        }
        if ($checkMx && function_exists('checkdnsrr')) {
            $domain = substr(strrchr($v, '@'), 1);
            $ascii = function_exists('idn_to_ascii') ? (idn_to_ascii($domain) ?: $domain) : $domain;
            if (!checkdnsrr($ascii, 'MX') && !checkdnsrr($ascii, 'A')) {
                $this->errors[$k] = 'This email domain does not seem to receive mail.';
                return '';
            }
        }
        return $v;
    }

    public function phone(string $k = 'phone', bool $required = false): string
    {
        $v = $this->clean($this->raw($k), false);
        if ($v === null) { $this->errors[$k] = 'Please check the number.'; return ''; }
        if ($v === '') {
            if ($required) $this->errors[$k] = 'Please enter a phone number.';
            return '';
        }
        $digits = preg_replace('/\D/', '', $v) ?? '';
        if (!preg_match('/^\+?[0-9 ()\-]{7,20}$/', $v) || strlen($digits) < 7 || strlen($digits) > 15) {
            $this->errors[$k] = 'Please check the number.';
            return '';
        }
        return $v;
    }

    public function text(string $k, string $label, int $min = 2, int $max = 150, bool $required = true): string
    {
        $v = $this->clean($this->raw($k), false);
        if ($v === null) { $this->errors[$k] = "Please check $label."; return ''; }
        if ($v === '') {
            if ($required) $this->errors[$k] = "Please enter $label.";
            return '';
        }
        $len = mb_strlen($v);
        if ($len < $min || $len > $max) {
            $this->errors[$k] = "Please keep $label between $min and $max characters.";
            return '';
        }
        return $v;
    }

    public function url(string $k, bool $required = false): string
    {
        $v = $this->clean($this->raw($k), false);
        if ($v === null) { $this->errors[$k] = 'Please enter a valid URL.'; return ''; }
        if ($v === '') {
            if ($required) $this->errors[$k] = 'Please enter a URL.';
            return '';
        }
        if (strlen($v) > 500 || !preg_match('~^https?://~i', $v) || !filter_var($v, FILTER_VALIDATE_URL)) {
            $this->errors[$k] = 'Please enter a valid URL (starting with https:// or http://).';
            return '';
        }
        return $v;
    }

    public function positiveInt(string $k, int $min = 1, int $max = 100000000): string
    {
        $v = $this->clean($this->raw($k), false);
        if ($v === null || !preg_match('/^\d+$/', $v) || (int) $v < $min || (int) $v > $max) {
            $this->errors[$k] = "Please enter a whole number ($min or more).";
            return '';
        }
        return $v;
    }

    /** @param string[] $allowed */
    public function choice(string $k, array $allowed, ?string $default = null): string
    {
        $v = $this->clean($this->raw($k), false) ?? '';
        if (in_array($v, $allowed, true)) return $v;
        if ($default !== null && $v === '') return $default;
        $this->errors[$k] = 'Please choose an option.';
        return '';
    }

    public function message(string $k = 'message', int $min = 5, int $max = 3000): string
    {
        $v = $this->clean($this->raw($k), true);
        if ($v === null) { $this->errors[$k] = 'Your message contains characters we can\'t accept.'; return ''; }
        $len = mb_strlen($v);
        if ($len < $min) { $this->errors[$k] = 'Please add a short message.'; return ''; }
        if ($len > $max) { $this->errors[$k] = "Please keep your message under $max characters."; return ''; }
        if (preg_match_all('~(https?://|www\.)~i', $v) > 3) {
            $this->errors[$k] = 'Please include no more than 3 links.';
            return '';
        }
        return $v;
    }

    public function consent(string $k = 'consent'): bool
    {
        if (($this->src[$k] ?? '') !== 'yes') {
            $this->errors[$k] = 'Please confirm you agree so we can reply.';
            return false;
        }
        return true;
    }
}

/* ------------------------------------------------------------------ */
/* CV upload checks — content-based, never stored on disk              */
/* ------------------------------------------------------------------ */

/** @return array{path:string,name:string,mime:string}|null */
function check_cv(?array $f, int $maxBytes, string $applicant, array &$errors): ?array
{
    if (!$f || !isset($f['error']) || is_array($f['error'])) {
        $errors['cv'] = 'Please attach your CV.';
        return null;
    }
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) {
        $errors['cv'] = 'File must be under ' . round($maxBytes / 1048576) . ' MB.';
        return null;
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        $errors['cv'] = 'Please attach your CV.';
        return null;
    }
    $size = (int) filesize($f['tmp_name']);
    if ($size <= 0 || $size > $maxBytes) {
        $errors['cv'] = 'File must be under ' . round($maxBytes / 1048576) . ' MB.';
        return null;
    }
    $ext = strtolower(pathinfo((string) $f['name'], PATHINFO_EXTENSION));
    $types = [
        'pdf'  => ['application/pdf'],
        'doc'  => ['application/msword', 'application/x-ole-storage', 'application/CDFV2', 'application/vnd.ms-office'],
        'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
    ];
    if (!isset($types[$ext])) {
        $errors['cv'] = 'Please upload a PDF or Word file.';
        return null;
    }
    $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']) ?: '';
    $head = (string) file_get_contents($f['tmp_name'], false, null, 0, 8);
    $magicOk = match ($ext) {
        'pdf'  => str_starts_with($head, '%PDF-'),
        'doc'  => str_starts_with($head, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"),
        'docx' => str_starts_with($head, "PK\x03\x04"),
    };
    if (!$magicOk || !in_array($mime, $types[$ext], true)) {
        $errors['cv'] = 'That file doesn\'t look like a real PDF or Word document.';
        return null;
    }
    if ($ext === 'docx' && class_exists('ZipArchive')) {
        $zip = new \ZipArchive();
        $ok = $zip->open($f['tmp_name']) === true && $zip->locateName('word/document.xml') !== false;
        $macro = $ok && $zip->locateName('word/vbaProject.bin') !== false;
        if ($ok) $zip->close();
        if (!$ok || $macro) {
            $errors['cv'] = 'Please upload a standard Word document (no macros).';
            return null;
        }
    }
    // Safe attachment name: never trust the visitor's file name
    $base = preg_replace('/[^A-Za-z0-9]+/', '-', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $applicant) ?: 'applicant');
    $base = trim((string) $base, '-') ?: 'applicant';
    return ['path' => $f['tmp_name'], 'name' => 'CV-' . substr($base, 0, 40) . '.' . $ext, 'mime' => $types[$ext][0]];
}

/* ------------------------------------------------------------------ */
/* Mail                                                                */
/* ------------------------------------------------------------------ */

function e(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

/** Build an HTML + plain-text email from label => value rows (all values escaped). */
function render_rows(string $title, array $rows): array
{
    $html = '<div style="font-family:Arial,sans-serif;font-size:15px;color:#13215A">'
        . '<h2 style="margin:0 0 16px;font-size:20px">' . e($title) . '</h2>'
        . '<table cellpadding="8" style="border-collapse:collapse;max-width:640px">';
    $text = $title . "\n" . str_repeat('=', mb_strlen($title)) . "\n\n";
    foreach ($rows as $label => $value) {
        if ($value === '' || $value === null) continue;
        $html .= '<tr><td style="vertical-align:top;color:#4A5370;white-space:nowrap;border-bottom:1px solid #eee"><b>'
            . e((string) $label) . '</b></td><td style="border-bottom:1px solid #eee">'
            . nl2br(e((string) $value)) . '</td></tr>';
        $text .= $label . ': ' . $value . "\n";
    }
    $html .= '</table><p style="color:#8a8fa3;font-size:12px;margin-top:20px">Sent from the website form. Reply to this email to answer the sender directly.</p></div>';
    return [$html, $text];
}

final class Mailer
{
    public function __construct(private array $cfg, private Store $store) {}

    private function base(): PHPMailer
    {
        $m = new PHPMailer(true);
        $m->CharSet = PHPMailer::CHARSET_UTF8;
        $m->XMailer = ' '; // don't advertise the library version
        $c = $this->cfg;
        switch ($c['transport'] ?? 'smtp') {
            case 'smtp':
                $m->isSMTP();
                $m->Host = (string) $c['host'];
                $m->Port = (int) $c['port'];
                $m->SMTPAuth = ($c['username'] ?? '') !== '';
                $m->Username = (string) ($c['username'] ?? '');
                $m->Password = (string) ($c['password'] ?? '');
                $m->SMTPSecure = ($c['secure'] ?? 'tls') === 'ssl' ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
                $m->Timeout = 15;
                break;
            case 'mail':
                $m->isMail();
                break;
            case 'file':
                break; // handled in send()
            default:
                throw new \RuntimeException('Unknown mail transport');
        }
        $m->setFrom((string) $c['from_email'], (string) ($c['from_name'] ?? ''));
        return $m;
    }

    /**
     * @param string[] $to
     * @param array{email:string,name:string}|null $replyTo
     * @param array<int,array{path:string,name:string,mime:string}> $attachments
     */
    public function send(array $to, string $subject, string $html, string $text, ?array $replyTo = null, array $attachments = []): void
    {
        $m = $this->base();
        foreach ($to as $addr) {
            $m->addAddress($addr);
        }
        if ($replyTo) {
            $m->addReplyTo($replyTo['email'], $replyTo['name']);
        }
        // subject is built from validated values; strip anything line-break-like regardless
        $m->Subject = trim(preg_replace('/[\r\n\t]+/', ' ', $subject) ?? '');
        $m->isHTML(true);
        $m->Body = $html;
        $m->AltBody = $text;
        foreach ($attachments as $a) {
            $m->addAttachment($a['path'], $a['name'], PHPMailer::ENCODING_BASE64, $a['mime'], 'attachment');
        }
        if (($this->cfg['transport'] ?? 'smtp') === 'file') {
            $m->preSend();
            $file = $this->store->path('outbox/' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.eml');
            file_put_contents($file, $m->getSentMIMEMessage(), LOCK_EX);
            return;
        }
        try {
            $m->send();
        } catch (MailException $ex) {
            throw new \RuntimeException('Mail failed: ' . $m->ErrorInfo, 0, $ex);
        }
    }
}

/* ------------------------------------------------------------------ */
/* Newsletter list (CSV in private storage, safe from formula injection) */
/* ------------------------------------------------------------------ */

function csv_safe(string $v): string
{
    return preg_match('/^[=+\-@\t\r]/', $v) ? "'" . $v : $v;
}

/** @return bool true if newly added, false if already subscribed */
function add_subscriber(Store $store, string $name, string $email): bool
{
    $file = $store->path('subscribers.csv');
    $fh = fopen($file, 'c+');
    if (!$fh) throw new \RuntimeException('Cannot open subscriber list');
    try {
        flock($fh, LOCK_EX);
        while (($row = fgetcsv($fh, 0, ',', '"', '\\')) !== false) {
            if (isset($row[1]) && strtolower($row[1]) === $email) {
                return false;
            }
        }
        if (ftell($fh) === 0) {
            fputcsv($fh, ['name', 'email', 'subscribed_at_utc'], ',', '"', '\\');
        }
        fseek($fh, 0, SEEK_END);
        fputcsv($fh, [csv_safe($name), csv_safe($email), gmdate('Y-m-d H:i:s')], ',', '"', '\\');
        return true;
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}
