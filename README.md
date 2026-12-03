# 3J United Mission Federation website

Plain HTML, CSS and JavaScript. No framework and no build step needed to deploy:
upload everything in this folder (except `_source`) to any web host.

## Pages
index.html (Home) · about.html · work.html · federation.html · news.html · careers.html · contact.html

## Things to update
- **Content marked "Sample" or "Draft"** on each page: replace it with 3J's real text, figures, names and photos.
- **Forms** (contact, careers with CV upload, newsletter): set `data-endpoint="..."` on each `<form>` to your
  mail handler (e.g. a PHP script on the host, Web3Forms or Formspree). Until then the form says it is not connected.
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
