# 3J United Mission Federation website

Plain HTML, CSS and JavaScript. No framework and no build step needed to deploy:
upload everything in this folder (except `_source`) to any web host.

## Pages
index.html (Home) · about.html · work.html · ngo-connect.html · federation.html · careers.html · contact.html
Error pages: 400 · 401 · 403 · 404 · 429 · 500 · 502 · 503 (wired up in `.htaccess`)

## Things to update
- **Content marked "Sample" or "Draft"** on each page: replace it with 3J's real text, figures, names and photos.
- **Forms**: already wired to `api/send.php`. See "Deploying" below for the one-time setup.
- **Colours**: the theme tokens at the top of `assets/css/main.css`.

## How the motion stays light
- Only `transform` and `opacity` are animated, and each lantern runs a single animation. Stars twinkle as 2 groups, not one by one.
- The hero animations pause when they're off screen.
- Quality adapts automatically (`assets/js/main.js`, "Adaptive quality"):
  - **full**: everything on.
  - **eco**: laptop on battery (switches back when the charger goes in), or the device dropped frames in a short check after load.
    Fewer lanterns, no mouse parallax, no cursor trail, and stars and glints stop twinkling.
  - **lite**: low-end devices (2 CPU cores or less, 2 GB RAM or less, or Data Saver on) or very slow frames. The lightest scene.
  The scene keeps moving in every tier. The phone's "reduce motion" setting stops all animation.
- The loading screen shows once per browser tab.
- Page changes use View Transitions (Chrome, Edge, Safari 18.2+): the header and sky stay put, the sun glides to its
  new position and only the content changes. They only work when the site is served (a host or VS Code Live Server),
  not when opened straight from the file.

## Editing many pages at once (optional)
The header, footer and hero scene are shared. `_source/build.py` regenerates all pages from
`_source/src/pages/*.html` (needs Python 3): `python _source/build.py`. You can also edit the HTML files directly.

## Logo files (assets/img)
- emblem-512.png / emblem.webp: round emblem (loading screen, footer, social preview)
- emblem.svg: vector emblem for print
- logo.png / logo.webp: full logo with tagline · logo-mark.*: letters only (header on light) · logo-mark-light.*: blue half in white (header on the dark sky)

## Deploying (PHP host: cPanel / Apache / LiteSpeed)
Needs PHP 8.1+ with the `fileinfo` and `mbstring` extensions (standard on cPanel). Vercel/Netlify can't run PHP.

1. Upload everything **except** `_source/` into `public_html` (or the domain's folder).
2. Create a private folder **outside** `public_html`, e.g. `/home/USER/umf-private` (permissions 700).
3. Copy `api/config.sample.php` to `api/config.php` **on the server** and fill in:
   - `allowed_origins`: the real domain(s), e.g. `https://www.3jumf.org`
   - `secret`: run `php -r "echo bin2hex(random_bytes(32));"` and paste the result
   - `storage_dir`: the private folder from step 2
   - `mail`: SMTP details of a mailbox on the same domain (needed for SPF/DKIM, so mail isn't marked as spam)
   - `recipients`: who receives each form
4. Turn on SSL (cPanel → SSL/TLS Status → AutoSSL), then uncomment the `Strict-Transport-Security` line in `.htaccess`.
5. Test each form once. Submissions arrive by email; newsletter sign-ups are also kept in `umf-private/subscribers.csv`.
   To test without sending real mail, set `'transport' => 'file'`; emails are then saved to `umf-private/outbox/`.
6. Using nginx instead of Apache? `.htaccess` is ignored there: block `/api/` except `send.php`, block `/_source/`,
   and copy the security headers from `.htaccess` into the server config.

## Vercel preview
The GitHub repo can stay connected to Vercel for previews. `.vercelignore` keeps `api/`, `_source/` and docs off Vercel
(it can't run PHP and would serve the code as plain text), and `vercel.json` adds the same security headers.
The forms only work on the PHP host; on Vercel they show an error message when submitted.

## Form security (api/send.php)
| Layer | What it does |
|---|---|
| Same-origin only | Requests must come from `allowed_origins`; cross-site requests are rejected |
| Signed form tokens | Each submission needs an HMAC-signed, single-use token, valid for 2 h; blocks bots, replays and forged posts |
| Speed trap | Sending under 3 s after the form loads is treated as a bot (the site retries automatically for real people) |
| Honeypot | A hidden field bots fill in; they get a fake "sent", and nothing is sent |
| Rate limits | Per visitor (IPv6 grouped per /64): contact 5/10 min + 20/day, careers 3/h + 6/day, newsletter 3/h; 200/h site-wide; auto-replies max 1/h per address |
| Validation | Allow-lists for dropdowns; strict name/email/phone rules; line breaks rejected (no email header injection); control and invisible characters stripped; max 3 links |
| CV uploads | PDF/DOC/DOCX only, ≤ 5 MB, checked by real file contents (not just the name), macro-enabled Word files refused, renamed safely, attached directly and **never stored on the server** |
| Email output | Every value HTML-escaped; visitor's address only in Reply-To; auto-reply never repeats what they typed (can't be used to relay spam) |
| Privacy | Logs keep only a keyed hash of the visitor's IP, never message content; consent checkbox required (India's DPDP Act) |
| Errors | Visitors see friendly messages; details go to the private log only |
| Server | `.htaccess` blocks config, library, storage and `_source`; sends CSP (inline scripts allowed only by hash), nosniff, frame and referrer headers; forces HTTPS |

Tested on Apache 2.4 + PHP 8.3: private files return 403, missing pages show the custom 404, all three forms deliver
(CV attached), and no page breaks the Content-Security-Policy. Note: the `Server:` header version is set by the host, not `.htaccess`.

`api/lib/PHPMailer` is PHPMailer 7.3.0 (LGPL-2.1, licence included), bundled so no Composer is needed on the host.
After editing pages in `_source`, run `python _source/build.py`. It also regenerates `.htaccess`, keeping the
Content-Security-Policy hashes in step with the scripts.
