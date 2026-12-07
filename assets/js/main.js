/* 3J United Mission Federation — shared script (all pages)
   No libraries. One passive scroll listener, one rAF loop that only runs while
   something is moving. Animates transform/opacity only. */
(() => {
  const doc = document.documentElement, body = document.body;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 2 || (navigator.deviceMemory || 4) <= 2
    || (navigator.connection && navigator.connection.saveData);
  const lite = reduce || lowEnd;
  const fine = matchMedia('(pointer: fine) and (hover: hover)').matches;
  if (lowEnd) doc.classList.add('lite');
  const eco = () => doc.classList.contains('eco') || doc.classList.contains('lite');

  /* ---------- Adaptive quality ----------
     1) Laptop on battery -> .eco (switches back when the charger goes in)
     2) A short frame-rate check after load: if frames are slow -> .eco, very slow -> .lite
     The scene keeps moving in every tier; only extras are removed. */
  let onBattery = false, slow = false;
  const applyEco = () => doc.classList.toggle('eco', onBattery || slow);
  if (!reduce && navigator.getBattery) {
    navigator.getBattery().then(b => {
      const upd = () => { onBattery = !b.charging; applyEco(); };
      upd(); b.addEventListener('chargingchange', upd);
    }).catch(() => {});
  }
  // Remember a slow-device verdict for the rest of the visit, so pages don't re-test and flip
  try { const v = sessionStorage.getItem('umf-tier'); if (v === 'lite') doc.classList.add('lite'); if (v === 'eco') slow = true; } catch (e) {}
  applyEco();
  const probe = (ms = 1600) => {
    if (reduce || document.hidden || doc.classList.contains('lite') || slow) return;
    const d = []; let t0 = 0, last = 0;
    const tick = t => {
      if (!t0) t0 = t; else d.push(t - last);
      last = t;
      if (t - t0 < ms) return requestAnimationFrame(tick);
      d.sort((x, y) => x - y);
      const median = d[Math.floor(d.length / 2)] || 16, p90 = d[Math.floor(d.length * 0.9)] || 16;
      let tier = '';
      if (median > 40) { doc.classList.add('lite'); tier = 'lite'; }
      else if (median > 22 || p90 > 45) { slow = true; applyEco(); tier = 'eco'; }
      try { if (tier) sessionStorage.setItem('umf-tier', tier); } catch (e) {}
    };
    requestAnimationFrame(tick);
  };

  /* ---------- Start frame-rate probe once loader clears ---------- */
  const startProbe = () => setTimeout(probe, doc.classList.contains('show-loader') ? 400 : 600);
  if (doc.classList.contains('show-loader') && $('#loader')) {
    addEventListener('umf:ready', () => setTimeout(probe, 1000), { once: true });
  } else {
    document.readyState === 'complete' ? startProbe() : addEventListener('load', startProbe, { once: true });
  }

  /* ---------- Custom cursor: a lantern ember with a short trail of sparks ----------
     Mouse/trackpad only. The ember follows the pointer exactly; 5 sparks chase it.
     The loop runs only while the pointer moves, then stops itself. */
  if (fine && !lite) {
    const ember = document.createElement('div');
    ember.className = 'ember'; ember.innerHTML = '<b></b><i></i>';
    const sparks = [0, 1, 2, 3, 4].map(k => {
      const el = document.createElement('div');
      el.className = 'spark';
      el.style.setProperty('--z', (6 - k) + 'px');
      el.style.setProperty('--o', (0.55 - k * 0.1).toFixed(2));
      return { el, x: -50, y: -50 };
    });
    [ember, ...sparks.map(s => s.el)].forEach(el => { el.setAttribute('aria-hidden', 'true'); body.append(el); });
    let px = -50, py = -50, running = false, idle;
    const setHover = t => {
      ember.classList.toggle('text', !!(t && t.closest('textarea,input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="submit"]):not([type="button"])')));
      ember.classList.toggle('hover', !!(t && t.closest('a,button,summary,label,[role="tab"],select,input[type="range"],input[type="radio"],input[type="checkbox"],input[type="file"],input[type="submit"],input[type="button"]')));
    };
    // Carry the cursor's position over from the previous page so it never blinks out
    try {
      const saved = JSON.parse(sessionStorage.getItem('umf-cur') || 'null');
      if (saved && matchMedia('(hover: hover)').matches) {
        px = saved.x; py = saved.y;
        ember.style.transform = `translate3d(${px}px,${py}px,0)`;
        sparks.forEach(s => { s.x = px; s.y = py; });
        doc.classList.add('has-cursor');
        requestAnimationFrame(() => setHover(document.elementFromPoint(px, py)));
      }
    } catch (e) {}
    const saveCur = () => { try { sessionStorage.setItem('umf-cur', JSON.stringify({ x: px, y: py })); } catch (e) {} };
    addEventListener('pagehide', saveCur);
    const loop = () => {
      let lx = px, ly = py, moving = false;
      for (const s of sparks) {
        s.x += (lx - s.x) * 0.38; s.y += (ly - s.y) * 0.38;
        s.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
        if (Math.abs(lx - s.x) + Math.abs(ly - s.y) > 0.4) moving = true;
        lx = s.x; ly = s.y;
      }
      if (moving) requestAnimationFrame(loop); else running = false;
    };
    addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      px = e.clientX; py = e.clientY;
      ember.style.transform = `translate3d(${px}px,${py}px,0)`;
      doc.classList.add('has-cursor', 'moving'); doc.classList.remove('cursor-out');
      clearTimeout(idle); idle = setTimeout(() => doc.classList.remove('moving'), 160);
      if (!running && !eco()) { running = true; requestAnimationFrame(loop); }
    }, { passive: true });
    document.addEventListener('pointerleave', () => doc.classList.add('cursor-out'));
    addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      px = e.clientX; py = e.clientY; saveCur();
      doc.classList.remove('cursor-out');
      if (e.button === 0) ember.classList.add('down');
    });
    ['pointerup', 'pointercancel', 'blur'].forEach(ev => addEventListener(ev, () => ember.classList.remove('down')));
    document.addEventListener('pointerover', e => { doc.classList.remove('cursor-out'); setHover(e.target); });
  } else {
    doc.classList.remove('has-cursor');
  }

  /* ---------- Header, parallax, back-to-top ---------- */
  const hdr = $('#hdr'), toTop = $('#toTop'), sky = $('.sky');
  const depthEls = (sky && !lite) ? $$('[data-depth]', sky) : [];
  const copy = sky && $('.copy', sky);
  const decos = lite ? [] : $$('.deco[data-speed]');
  let lastY = scrollY, queued = false, mx = 0, my = 0, cmx = 0, cmy = 0;
  let skyH = sky ? sky.offsetHeight : 0;
  addEventListener('resize', () => { skyH = sky ? sky.offsetHeight : 0; }, { passive: true });

  const frame = () => {
    queued = false;
    const y = scrollY, vh = innerHeight;
    hdr.classList.toggle('solid', y > 40);
    if (!body.classList.contains('menu-open')) hdr.classList.toggle('hide', y > lastY && y > 420);
    lastY = y;
    toTop && toTop.classList.toggle('show', y > vh * 1.2);

    if (sky && y < skyH) {
      if (eco()) { mx = my = 0; }
      cmx += (mx - cmx) * 0.07; cmy += (my - cmy) * 0.07;
      for (const el of depthEls) {
        const d = +el.dataset.depth;
        el.style.transform = `translate3d(${(cmx * d * 40).toFixed(2)}px,${(y * d + cmy * d * 20).toFixed(2)}px,0)`;
      }
      if (copy && !lite) {
        copy.style.transform = `translate3d(0,${(y * -0.18).toFixed(2)}px,0)`;
        copy.style.opacity = Math.max(0, 1 - y / (skyH * 0.75)).toFixed(3);
      }
      if (Math.abs(mx - cmx) + Math.abs(my - cmy) > 0.002) queue();
    }
    for (const el of decos) {
      const r = el.parentElement.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) continue;
      el.style.transform = `translate3d(0,${((r.top + r.height / 2 - vh / 2) * +el.dataset.speed).toFixed(2)}px,0)`;
    }
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue, { passive: true });
  if (sky && fine && !lite) {
    sky.addEventListener('pointermove', e => {
      if (eco()) return;
      mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; queue();
    }, { passive: true });
  }
  frame();
  toTop && toTop.addEventListener('click', () => scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }));

  // Pause the sky animations when it's off screen
  let skyVisible = true;
  const pauseSky = () => sky && sky.classList.toggle('paused', !skyVisible || body.classList.contains('menu-open'));
  if (sky) new IntersectionObserver(([en]) => { skyVisible = en.isIntersecting; pauseSky(); }).observe(sky);
  const mq = $('.marquee');
  if (mq) new IntersectionObserver(([en]) => mq.classList.toggle('paused', !en.isIntersecting)).observe(mq);

  /* ---------- Reveal + count-up ---------- */
  const countUp = el => {
    const end = +el.dataset.count, suf = el.dataset.suffix || '';
    if (reduce) { el.textContent = end.toLocaleString('en-IN') + suf; return; }
    const t0 = performance.now();
    const step = t => {
      const p = Math.min((t - t0) / 1600, 1), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(end * e).toLocaleString('en-IN') + (p === 1 ? suf : '');
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const io = new IntersectionObserver(ents => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      en.target.classList.add('in');
      $$('[data-count]', en.target).forEach(countUp);
      io.unobserve(en.target);
    }
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });
  $$('[data-reveal],.step').forEach(el => io.observe(el));

  /* ---------- Mobile menu ---------- */
  const burger = $('#burger');
  const setMenu = (open, instant) => {
    if (instant) body.classList.add('menu-instant');
    body.classList.toggle('menu-open', open);
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) hdr.classList.remove('hide');
    pauseSky();
    if (instant) requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove('menu-instant')));
  };
  burger.addEventListener('click', () => setMenu(!body.classList.contains('menu-open')));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

  // Tapping a link in the open mobile menu: let the menu glide shut first, then change page.
  // (Otherwise the page-change snapshot captures the open menu and it lingers over the new page.)
  $$('#nav a').forEach(a => a.addEventListener('click', e => {
    if (!body.classList.contains('menu-open') || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const url = new URL(a.href, location.href);
    e.preventDefault();
    setMenu(false);
    if (url.pathname === location.pathname && url.hash) { setTimeout(() => location.hash = url.hash, 260); return; }
    setTimeout(() => { location.href = url.href; }, reduce ? 0 : 260);
  }));

  // Page-change animation: skip it on low-end devices / reduced motion; never snapshot an open menu
  addEventListener('pageswap', e => {
    if (body.classList.contains('menu-open')) setMenu(false, true);
    if (e.viewTransition && (doc.classList.contains('lite') || reduce)) e.viewTransition.skipTransition();
  });
  addEventListener('pagereveal', e => {
    if (e.viewTransition && (doc.classList.contains('lite') || reduce)) e.viewTransition.skipTransition();
  });
  // Coming back with the Back button (page restored from cache): make sure the menu is shut
  addEventListener('pageshow', e => { if (e.persisted) setMenu(false, true); });

  /* ---------- Tabs ---------- */
  $$('[role="tablist"]').forEach(list => {
    const tabs = $$('[role="tab"]', list);
    const pick = t => tabs.forEach(x => {
      const on = x === t, p = $('#' + x.getAttribute('aria-controls'));
      x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; p.hidden = !on;
      if (on) { p.classList.remove('swap'); void p.offsetWidth; p.classList.add('swap'); }
    });
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => pick(t));
      t.addEventListener('keydown', e => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); e.preventDefault();
      });
    });
  });

  /* ---------- Network map ---------- */
  const pins = $$('#pins .pin'), chap = $$('#chapters button');
  chap.forEach(b => {
    const show = () => { const i = +b.dataset.pin;
      pins.forEach((p, k) => p.classList.toggle('on', k === i));
      chap.forEach((c, k) => c.classList.toggle('on', k === i)); };
    b.addEventListener('click', show); b.addEventListener('mouseenter', show); b.addEventListener('focus', show);
  });

  /* ---------- Preselect enquiry type from ?topic= ---------- */
  const topic = new URLSearchParams(location.search).get('topic');
  const sel = $('#interest');
  if (topic && sel) [...sel.options].forEach(o => { if (o.value.toLowerCase() === topic.toLowerCase()) sel.value = o.value; });

  /* ---------- Forms (contact, careers, ngo-connect) ----------
     Talks to api/send.php: fetches a signed single-use token when the visitor starts typing,
     validates in the browser first (the server validates again), and shows the server's messages. */
  const isUrl = v => {
    if (!v.trim()) return true;
    try { const u = new URL(v.trim()); return u.protocol === 'http:' || u.protocol === 'https:'; }
    catch (_) { return false; }
  };
  const rules = {
    name: v => (v.trim().length > 1 && v.trim().length <= 80 && /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(v.trim())) || 'Please enter your name (letters only).',
    email: v => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) && v.length <= 254) || 'Please enter a valid email.',
    phone: (v, el) => (!v.trim() ? (!el.required || 'Please enter a phone number.') : /^\+?[0-9 ()\-]{7,20}$/.test(v.trim()) || 'Please check the number.'),
    message: v => (v.trim().length > 4 && v.length <= 3000) || (v.length > 3000 ? 'Please keep it under 3000 characters.' : 'Please add a short message.'),
    role: v => !!v || 'Please choose an option.',
    org_name: v => (v.trim().length > 1 && v.trim().length <= 120) || 'Please enter your organisation name.',
    location: v => (v.trim().length > 1 && v.trim().length <= 120) || 'Please enter your city and state.',
    reg_type: v => !!v || 'Please choose a registration type.',
    reg_number: v => (v.trim().length > 1 && v.trim().length <= 80) || 'Please enter your registration number.',
    website: v => isUrl(v) || 'Please enter a valid URL (starting with https:// or http://).',
    focus_area: v => !!v || 'Please choose a focus area.',
    project_title: v => (v.trim().length > 2 && v.trim().length <= 150) || 'Please enter a project title.',
    summary: v => (v.trim().length > 9 && v.length <= 1000) || (v.length > 1000 ? 'Please keep it under 1000 characters.' : 'Please add a short project summary (at least 10 characters).'),
    beneficiaries: v => (/^\d+$/.test(v.trim()) && +v.trim() >= 1 && +v.trim() <= 100000000) || 'Please enter a whole number (1 or more).',
    timeline: v => !!v || 'Please choose a timeline.',
    docs_url: v => isUrl(v) || 'Please enter a valid URL (starting with https:// or http://).'
  };
  $$('form[data-form]').forEach(form => {
    const status = $('.status', form);
    const okPanel = $('[data-success]', form);
    const endpoint = form.dataset.endpoint;
    let token = null, tokenAt = 0, tokenReq = null;

    // Live character counter(s)
    const counters = $$('[data-count-for]', form).map(c => {
      const target = $('#' + c.dataset.countFor, form);
      const max = target ? (+target.getAttribute('maxlength') || 1000) : 1000;
      const upd = () => {
        const len = target ? target.value.length : 0;
        c.textContent = `${len} / ${max}`;
        c.classList.toggle('near', len >= max * 0.9);
      };
      if (target) { target.addEventListener('input', upd); upd(); }
      return upd;
    });

    // Live budget slider + stepped radio readout
    const budgetLive = $('[data-budget-live]', form);
    const budgetSlider = $('[data-budget-slider]', form);
    const budgetRange = $('[data-budget-range]', form);
    const radios = $$('input[type="radio"][name="budget"]', form);
    const updBudget = () => {
      const idx = radios.findIndex(r => r.checked);
      if (budgetSlider && budgetRange) {
        budgetSlider.classList.toggle('is-unset', idx === -1);
        const step = idx === -1 ? 0 : idx;
        budgetSlider.style.setProperty('--p', (step / Math.max(1, radios.length - 1)).toFixed(4));
        budgetRange.value = String(step);
        budgetRange.setAttribute('aria-valuetext', idx === -1 ? 'Not selected' : radios[idx].value);
      }
      if (!budgetLive) return;
      if (idx === -1) {
        budgetLive.classList.remove('picked');
        budgetLive.textContent = 'Slide or select a budget range';
        return;
      }
      budgetLive.classList.add('picked');
      budgetLive.textContent = "You're requesting: ";
      const b = document.createElement('strong');
      b.textContent = radios[idx].value;
      budgetLive.append(b);
    };
    if (radios.length) {
      radios.forEach(r => r.addEventListener('change', () => { updBudget(); check(r); }));
      if (budgetRange) {
        const syncFromRange = () => {
          const i = Math.min(radios.length - 1, Math.max(0, +budgetRange.value || 0));
          radios[i].checked = true;
          updBudget();
          check(radios[i]);
        };
        budgetRange.addEventListener('input', syncFromRange);
        budgetRange.addEventListener('change', syncFromRange);
        budgetRange.addEventListener('pointerup', syncFromRange);
        budgetRange.addEventListener('keydown', e => {
          if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
            requestAnimationFrame(syncFromRange);
          }
        });
      }
      updBudget();
    }

    // Fetch a form token once the visitor starts filling the form (tokens last 2 hours)
    const getToken = async (fresh = false) => {
      if (!endpoint) return null;
      if (!fresh && token && Date.now() - tokenAt < 100 * 60 * 1000) return token;
      if (!fresh && tokenReq) return tokenReq;
      tokenReq = fetch(endpoint + '?action=token', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(r => r.json()).then(j => { if (j.ok) { token = j.token; tokenAt = Date.now(); } return token; })
        .catch(() => null).finally(() => { tokenReq = null; });
      return tokenReq;
    };
    form.addEventListener('focusin', () => { if (!token) getToken(); }, { once: true });

    const setErr = (i, res) => {
      const el = i && i.closest ? i : (i && i[0]);
      const w = el && el.closest('.f'); if (!w) return;
      w.classList.toggle('err', res !== true);
      let m = $('.msg', w);
      if (!m) { m = document.createElement('span'); m.className = 'msg'; w.append(m); }
      m.textContent = res === true ? '' : res;
      if (el.type === 'radio') $$('input[type="radio"][name="' + el.name + '"]', form).forEach(r => r.setAttribute('aria-invalid', res !== true));
      else el.setAttribute('aria-invalid', res !== true);
    };
    const check = i => {
      let res = true;
      if (i.type === 'checkbox') res = !i.required || i.checked || 'Please tick this box so we can continue.';
      else if (i.type === 'radio') {
        const grp = $$('input[type="radio"][name="' + i.name + '"]', form);
        res = !grp.some(r => r.required) || grp.some(r => r.checked) || 'Please select a budget range.';
      }
      else if (rules[i.name]) res = rules[i.name](i.value, i);
      if (i.type === 'file') {
        const f = i.files[0];
        if (i.required && !f) res = 'Please attach your CV.';
        else if (f && f.size > 5 * 1024 * 1024) res = 'File must be under 5 MB.';
        else if (f && !/\.(pdf|docx?)$/i.test(f.name)) res = 'Please upload a PDF or Word file.';
      }
      setErr(i, res);
      return res === true;
    };
    $$('input:not([type="radio"]),textarea,select', form).forEach(i => i.addEventListener(i.type === 'file' || i.type === 'checkbox' ? 'change' : 'blur', () => check(i)));

    const say = (msg, kind) => { status.className = 'status' + (kind ? ' ' + kind : ''); status.textContent = msg; };

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (okPanel) okPanel.hidden = true;
      const seenRadio = new Set();
      const fields = $$('input:not(.hp):not([type=hidden]),textarea,select', form).filter(el => {
        if (el.type !== 'radio') return true;
        if (seenRadio.has(el.name)) return false;
        seenRadio.add(el.name);
        return true;
      });
      if (!fields.map(check).every(Boolean)) {
        say('Please fix the highlighted fields.', 'bad');
        fields.find(f => f.getAttribute('aria-invalid') === 'true')?.focus();
        return;
      }
      if (!endpoint) { say('This form is not connected yet, so nothing was sent.', 'bad'); return; }
      const btn = $('button[type="submit"]', form);
      if (!$('.spin', btn)) {
        const sp = document.createElement('span');
        sp.className = 'spin';
        sp.setAttribute('aria-hidden', 'true');
        btn.prepend(sp);
      }
      btn.disabled = true; btn.classList.add('loading'); say('Sending…');

      const post = async (retry) => {
        const t = await getToken();
        if (!t) throw new Error('offline');
        const fd = new FormData(form); fd.set('_token', t);
        const r = await fetch(endpoint, { method: 'POST', body: fd, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        let j = {}; try { j = await r.json(); } catch (_) {}
        token = null; // tokens are single use
        // Expired token, or sent faster than a human could: wait / refresh once, then retry automatically
        if (retry && (j.code === 'token' || j.code === 'too_fast')) {
          if (j.code === 'too_fast') await new Promise(res => setTimeout(res, (+r.headers.get('Retry-After') || 2) * 1000));
          await getToken(true);
          return post(false);
        }
        return { r, j };
      };

      try {
        const { r, j } = await post(true);
        if (r.ok && j.ok) {
          form.reset(); $$('.f', form).forEach(w => w.classList.remove('err'));
          counters.forEach(fn => fn());
          updBudget();
          const msg = j.message || 'Thank you, your message has been sent.';
          if (okPanel) {
            say('', '');
            const p = $('p', okPanel);
            if (p) p.textContent = msg;
            okPanel.hidden = false;
          } else {
            say(msg, 'ok');
          }
        } else {
          if (j.errors) Object.entries(j.errors).forEach(([k, m]) => { const i = form.elements[k]; if (i) setErr(i, m); });
          say(j.message || 'Something went wrong. Please try again.', 'bad');
          if (j.errors) fields.find(f => f.getAttribute('aria-invalid') === 'true')?.focus();
        }
      } catch (err) {
        say('We could not reach the server. Please check your connection and try again.', 'bad');
      } finally { btn.disabled = false; btn.classList.remove('loading'); }
    });
  });

  const yr = $('#yr'); if (yr) yr.textContent = new Date().getFullYear();
})();
