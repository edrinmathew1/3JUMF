"""Builds the static multi-page site from shared partials + page bodies.
Output is plain HTML that runs on any host (no build step needed to deploy)."""
import random, pathlib, re

SRC = pathlib.Path(__file__).parent / "src" / "pages"
OUT = pathlib.Path(__file__).resolve().parent.parent  # the site folder

NAV = [("index.html", "Home"), ("about.html", "About"), ("work.html", "Our Work"),
       ("federation.html", "Federation"), ("news.html", "News"), ("careers.html", "Careers"),
       ("contact.html", "Contact")]

ARROW = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'


def wave(amp, fill, stroke=None):
    # two identical 1440-wide periods (each 2 x 720 humps) so a -50% slide loops seamlessly
    d = f"M0 100 Q180 {100-amp} 360 100 T720 100" + "".join(f" T{x} 100" for x in range(1080, 2881, 360))
    s = f'<path d="{d}" fill="none" stroke="{stroke}" stroke-width="2" opacity=".5"/>' if stroke else ""
    return (f'<svg viewBox="0 0 2880 200" preserveAspectRatio="none">'
            f'<path d="{d} V200 H0Z" fill="{fill}"/>{s}</svg>')


def scene(lanterns=14, floaters=4, stars=28, sun_x="78%"):
    # Fixed seeds: every page draws the SAME lanterns/stars, so the sky never "jumps" between pages
    r = random.Random(7)
    lan = []
    for i in range(14):
        x = r.uniform(4, 94); s = r.uniform(.55, 1.35); t = r.uniform(16, 30)
        lan.append(f'<span class="lantern" style="--x:{x:.1f}%;--s:{s:.2f};--t:{t:.1f}s;--d:-{r.uniform(0,t):.1f}s;--dx:{r.uniform(-60,60):.0f}px"><i></i></span>')
    rs = random.Random(3)
    st = [f'<i style="left:{rs.uniform(2,98):.1f}%;top:{rs.uniform(3,48):.1f}%;--d:-{rs.uniform(0,4):.1f}s"></i>' for _ in range(28)]
    rf = random.Random(5)
    fl = [f'<span class="floaty" style="--x:{rf.uniform(8,90):.1f}%;--s:{rf.uniform(.7,1.1):.2f};--d:-{rf.uniform(0,4):.1f}s"><i></i></span>' for _ in range(4)]
    st = st[:stars]
    st = f'<div class="tw a">{"".join(st[0::2])}</div><div class="tw b">{"".join(st[1::2])}</div>'
    fl = "".join(fl[:floaters])
    return f'''<div class="layer stars" data-depth="0.5" aria-hidden="true">{st}</div>
    <div class="layer" data-depth="-0.12" aria-hidden="true" style="--sx:{sun_x}"><div class="sun" style="--sx:{sun_x}"></div></div>
    <div class="layer lanterns" data-depth="0.22" aria-hidden="true">{"".join(lan[:lanterns])}</div>
    <div class="layer floaters" aria-hidden="true">{fl}</div>
    <div class="waves" aria-hidden="true">
      <div class="wave w1">{wave(26, "#3E73D6")}</div>
      <div class="wave w2">{wave(34, "#2152B8", "#8FB6F0")}</div>
      <div class="wave w3">{wave(22, "#13215A", "#3E73D6")}</div>
      <div class="glint" style="--sx:{sun_x}"></div>
    </div>'''


def banner(title, lede, crumb, links=()):
    return f'''<section class="sky banner on-dark">
    {scene(lanterns=10, floaters=3, stars=22)}
    <div class="wrap copy">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a><span aria-hidden="true">/</span><span>{crumb}</span></nav>
      <h1><span class="line"><span>{title}</span></span></h1>
      <p class="lede">{lede}</p>
      {onpage(links)}
    </div>
  </section>'''


def onpage(links):
    if not links:
        return ""
    items = "".join(f'<a href="#{i}">{t}</a>' for i, t in links)
    return f'<nav class="onpage" aria-label="On this page">{items}</nav>'


def head(title, desc, home, page):
    full = "3J United Mission Federation" if home else f"{title} · 3J United Mission Federation"
    return f'''<!DOCTYPE html>
<html lang="en" data-page="{page}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{full}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#13215A">
<meta property="og:title" content="{full}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="assets/img/emblem-512.png">
<link rel="icon" href="assets/img/favicon-64.png" type="image/png">
<link rel="apple-touch-icon" href="assets/img/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@600;700&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="preload" as="image" href="assets/img/emblem.webp">
<link rel="stylesheet" href="assets/css/main.css">
<script>var d=document.documentElement;d.classList.add('js');d.style.setProperty('--clock',(-(Date.now()/1000)%86400).toFixed(3)+'s');try{{if(sessionStorage.getItem('umf-seen'))document.documentElement.classList.add('seen')}}catch(e){{}}</script>
<script type="speculationrules">{{"prerender":[{{"where":{{"href_matches":"/*.html"}},"eagerness":"moderate"}}]}}</script>
</head>
<body>
<div class="loader" id="loader" aria-hidden="true"><div class="loader-in"><img src="assets/img/emblem.webp" width="168" height="168" alt=""><span class="loader-shadow"></span><span class="loader-bar"><i></i></span></div></div>
<a class="skip" href="#main">Skip to content</a>
'''


def header(current):
    links = "\n      ".join(
        f'<a href="{h}"{" aria-current=\"page\"" if h == current else ""}>{t}</a>' for h, t in NAV)
    return f'''<header class="hdr" id="hdr">
  <div class="wrap">
    <a class="brand" href="index.html" aria-label="3J United Mission Federation, home">
      <picture><img class="on-sky" src="assets/img/logo-mark-light.webp" width="320" height="70" alt="3JUMF"><img class="on-light" src="assets/img/logo-mark.webp" width="320" height="70" alt="" aria-hidden="true"></picture>
      <b>United Mission Federation</b>
    </a>
    <button class="burger" id="burger" aria-label="Open menu" aria-expanded="false" aria-controls="nav"><span></span></button>
    <nav class="nav" id="nav" aria-label="Main">
      {links}
      <a class="btn btn-accent" href="contact.html?topic=Volunteer">Get involved</a>
    </nav>
  </div>
</header>
'''


FOOTER = f'''<footer class="ftr">
  <div class="wrap">
    <div class="ftr-grid">
      <div class="stack" style="gap:14px">
        <img class="emb" src="assets/img/emblem.webp" width="96" height="96" alt="3J United Mission Federation emblem" loading="lazy">
        <p style="max-width:32ch">Innovation, growth and togetherness: lifting communities, one light at a time.</p>
      </div>
      <div><h4>Federation</h4><ul><li><a href="about.html">About us</a></li><li><a href="about.html#values">Our values</a></li><li><a href="about.html#board">Board</a></li><li><a href="federation.html">Chapters &amp; members</a></li></ul></div>
      <div><h4>Get involved</h4><ul><li><a href="work.html">Our work</a></li><li><a href="careers.html">Careers</a></li><li><a href="contact.html?topic=Volunteer">Volunteer</a></li><li><a href="news.html">News &amp; events</a></li></ul></div>
      <div><h4>Registered office</h4><ul><li>34/6, 1st Floor, Banaswadi Main Road,<br>Bengaluru, Karnataka 560033</li><li><a href="contact.html">Contact us</a></li></ul></div>
    </div>
    <div class="base"><span>© <span id="yr">2026</span> 3J United Mission Federation</span><span>CIN U88900KA2026NPL221547</span></div>
  </div>
</footer>
<button class="to-top" id="toTop" aria-label="Back to top"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
<script>setTimeout(function(){{var l=document.getElementById('loader');if(l)l.remove();document.body.classList.add('ready')}},6000)</script>
<script src="assets/js/main.js" defer></script>
</body>
</html>
'''

PAGES = {
    "index.html": dict(title="Home", desc="3J United Mission Federation: bringing people and organisations together to lift communities with care, dignity and hope.", home=True),
    "about.html": dict(title="About", desc="Who we are: the story, values, board and policies of 3J United Mission Federation.",
                       banner=("Many hands, <span class=\"warm\">one light</span>", "Who we are, what we believe, and the people who guide the federation.", "About", (("overview","Overview"),("values","Values"),("journey","Journey"),("board","Board"),("policies","Policies")))),
    "work.html": dict(title="Our Work", desc="The programmes of 3J United Mission Federation: outreach, education, health and livelihoods.",
                      banner=("Where the light <span class=\"warm\">reaches</span>", "The programmes we run with our members and partners, close to the people they serve.", "Our Work", (("programmes","Programmes"),("standards","Our standards"),("process","How we work")))),
    "federation.html": dict(title="Federation", desc="The 3J United Mission Federation network: chapters, member organisations and how to join.",
                            banner=("One hub. <span class=\"warm\">Many lights.</span>", "A growing family of chapters and member organisations, rising together.", "Federation", (("network","Network"),("benefits","Why join"),("tiers","Membership types"),("join","How to join")))),
    "news.html": dict(title="News & Events", desc="News, stories and events from 3J United Mission Federation.",
                      banner=("News &amp; <span class=\"warm\">events</span>", "Stories from the field, announcements and ways to join us in person.", "News", (("featured","Featured"),("latest","Latest"),("subscribe","Subscribe")))),
    "careers.html": dict(title="Careers", desc="Work and volunteer with 3J United Mission Federation.",
                         banner=("Carry the <span class=\"warm\">light</span> with us", "Roles, volunteering and how to apply.", "Careers", (("why","Why join"),("roles","Opportunities"),("process","Hiring process"),("apply","Apply")))),
    "contact.html": dict(title="Contact", desc="Contact 3J United Mission Federation in Bengaluru.",
                         banner=("Let's <span class=\"warm\">talk</span>", "Questions, partnerships or volunteering: the right person will reply.", "Contact", (("form","Send a message"),("routes","Other ways"),("faq","FAQ")))),
}

import hashlib, base64

# ---------- custom error pages (wired up in .htaccess ErrorDocument) ----------
ERRORS = {
    400: ("That didn't quite <span class=\"warm\">land</span>", "Bad request", "Something in that request didn't make sense to our server. Please go back and try again."),
    401: ("Members <span class=\"warm\">only</span>", "Sign-in required", "This area needs you to sign in first."),
    403: ("This lantern is <span class=\"warm\">private</span>", "Access denied", "You don't have permission to view this page."),
    404: ("Lost at <span class=\"warm\">sea</span>", "Page not found", "We couldn't find that page, but the lanterns are still rising. Let's get you back on course."),
    429: ("Slow down a <span class=\"warm\">little</span>", "Too many requests", "You've made a lot of requests in a short time. Please wait a few minutes and try again."),
    500: ("Our lantern <span class=\"warm\">flickered</span>", "Server error", "Something went wrong on our side. We're on it. Please try again in a little while."),
    502: ("A wave got in the <span class=\"warm\">way</span>", "Bad gateway", "Our server couldn't get a proper response just now. Please try again shortly."),
    503: ("Back very <span class=\"warm\">soon</span>", "Down for maintenance", "We're making a few improvements. Please check back shortly."),
}
ERROR_BODY = (SRC.parent / "error-body.html").read_text()
for code, (title, short, lede) in ERRORS.items():
    PAGES[f"{code}.html"] = dict(title=short, desc=short, error=code,
                                 banner=(title, lede, f"Error {code}", ()))

def csp_hashes(html):
    """sha256 hashes of every inline <script>, so the CSP allows exactly these and nothing else."""
    out = set()
    for body in re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S):
        out.add("'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'")
    return out

ALL_HASHES = set()
for fn, m in PAGES.items():
    body = (SRC / fn).read_text() if "error" not in m else ERROR_BODY.replace("{{CODE}}", str(m["error"]))
    body = body.replace("{{SCENE_HOME}}", scene()).replace("{{ARROW}}", ARROW)
    top = banner(*m["banner"]) if "banner" in m else ""
    html = head(m["title"], m["desc"], m.get("home"), fn[:-5]) + header(fn) + f'<main id="main">\n  {top}\n{body}\n</main>\n' + FOOTER
    if "error" in m:
        html = html.replace('<meta name="description"', '<meta name="robots" content="noindex">\n<meta name="description"')
        html = html.replace('<html lang="en" data-page=', '<html lang="en" data-error data-page=', 1)
        # big error number above the title
        html = html.replace('<h1><span class="line">', f'<p class="err-code" aria-hidden="true">{m["error"]}</p>\n      <h1><span class="line">', 1)
        # error pages can be served from any path: make links absolute; no prefetching from them
        html = re.sub(r'(href|src|srcset)="(?!https?:|#|/|mailto:)([^"]+)"', r'\1="/\2"', html)
        html = re.sub(r'<script type="speculationrules">.*?</script>\n', '', html, flags=re.S)
    ALL_HASHES |= csp_hashes(html)
    (OUT / fn).write_text(html)
    print(fn, len(html))


# ---------- root .htaccess (Apache / LiteSpeed) with a CSP that matches the inline scripts above ----------
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self' " + " ".join(sorted(ALL_HASHES)),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
])
(OUT / ".htaccess").write_text((pathlib.Path(__file__).parent / "htaccess.template").read_text().replace("{{CSP}}", CSP))
print(".htaccess", len(ALL_HASHES), "script hashes")


# ---------- Vercel (preview hosting): same security headers; PHP and source are never uploaded (.vercelignore) ----------
import json
SEC = [
    {"key": "Content-Security-Policy", "value": CSP},
    {"key": "X-Content-Type-Options", "value": "nosniff"},
    {"key": "X-Frame-Options", "value": "DENY"},
    {"key": "Referrer-Policy", "value": "strict-origin-when-cross-origin"},
    {"key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), payment=(), usb=()"},
    {"key": "Cross-Origin-Opener-Policy", "value": "same-origin"},
]
(OUT / "vercel.json").write_text(json.dumps({"headers": [{"source": "/(.*)", "headers": SEC}]}, indent=2) + "\n")
