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

  /* ---------- Loader: first visit in a session only ---------- */
  const loader = $('#loader');
  const start = performance.now();
  const ready = () => requestAnimationFrame(() => body.classList.add('ready'));
  if (loader && !doc.classList.contains('seen')) {
    const done = () => {
      const wait = Math.max(0, (reduce ? 300 : 1300) - (performance.now() - start));
      setTimeout(() => {
        loader.classList.add('out');
        try { sessionStorage.setItem('umf-seen', '1'); } catch (e) {}
        ready();
        setTimeout(() => { loader.remove(); setTimeout(probe, 400); }, 700);
      }, wait);
    };
    document.readyState === 'complete' ? done() : addEventListener('load', done, { once: true });
  } else { loader && loader.remove(); ready(); addEventListener('load', () => setTimeout(probe, 600), { once: true }); }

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
      ember.classList.toggle('text', !!(t && t.closest('input,textarea')));
      ember.classList.toggle('hover', !!(t && t.closest('a,button,summary,label,[role="tab"],select')));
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
    addEventListener('pagehide', () => { try { sessionStorage.setItem('umf-cur', JSON.stringify({ x: px, y: py })); } catch (e) {} });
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
    addEventListener('pointerdown', e => { if (e.button === 0) ember.classList.add('down'); });
    ['pointerup', 'pointercancel', 'blur'].forEach(ev => addEventListener(ev, () => ember.classList.remove('down')));
    document.addEventListener('pointerover', e => setHover(e.target));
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
  if (sky) new IntersectionObserver(([en]) => sky.classList.toggle('paused', !en.isIntersecting)).observe(sky);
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
  const setMenu = open => {
    body.classList.toggle('menu-open', open);
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) hdr.classList.remove('hide');
  };
  burger.addEventListener('click', () => setMenu(!body.classList.contains('menu-open')));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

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

  /* ---------- News filter ---------- */
  const chips = $$('.chip[data-filter]');
  chips.forEach(c => c.addEventListener('click', () => {
    chips.forEach(x => x.setAttribute('aria-pressed', x === c));
    const f = c.dataset.filter;
    $$('.post[data-cat]').forEach(p => {
      const show = f === 'all' || p.dataset.cat === f;
      p.classList.toggle('gone', !show);
      if (show) { p.classList.remove('swap'); void p.offsetWidth; p.classList.add('swap'); }
    });
  }));

  /* ---------- Preselect enquiry type from ?topic= ---------- */
  const topic = new URLSearchParams(location.search).get('topic');
  const sel = $('#interest');
  if (topic && sel) [...sel.options].forEach(o => { if (o.value.toLowerCase() === topic.toLowerCase()) sel.value = o.value; });

  /* ---------- Forms (contact + careers) ---------- */
  const rules = {
    name: v => v.trim().length > 1 || 'Please enter your name.',
    email: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || 'Please enter a valid email.',
    phone: v => !v.trim() || /^[+\d][\d\s-]{6,}$/.test(v.trim()) || 'Please check the number.',
    message: v => v.trim().length > 4 || 'Please add a short message.',
    role: v => !!v || 'Please choose an option.'
  };
  $$('form[data-form]').forEach(form => {
    const status = $('.status', form);
    const check = i => {
      let res = true;
      if (rules[i.name]) res = rules[i.name](i.value);
      if (i.type === 'file' && i.files[0]) {
        const f = i.files[0];
        if (f.size > 5 * 1024 * 1024) res = 'File must be under 5 MB.';
        else if (!/\.(pdf|docx?)$/i.test(f.name)) res = 'Please upload a PDF or Word file.';
      }
      if (i.type === 'file' && i.required && !i.files[0]) res = 'Please attach your CV.';
      const w = i.closest('.f'); if (!w) return res === true;
      w.classList.toggle('err', res !== true);
      $('.msg', w).textContent = res === true ? '' : res;
      i.setAttribute('aria-invalid', res !== true);
      return res === true;
    };
    $$('input,textarea,select', form).forEach(i => i.addEventListener(i.type === 'file' ? 'change' : 'blur', () => check(i)));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fields = $$('input:not(.hp),textarea,select', form);
      const ok = fields.map(check).every(Boolean);
      status.className = 'status';
      if (!ok) { status.textContent = 'Please fix the highlighted fields.'; status.classList.add('bad');
        fields.find(f => f.getAttribute('aria-invalid') === 'true')?.focus(); return; }
      if ($('.hp', form).value) return;
      const endpoint = form.dataset.endpoint;
      if (!endpoint) { status.textContent = 'This form is not connected to an inbox yet, so nothing was sent.'; status.classList.add('bad'); return; }
      const btn = $('button[type="submit"]', form);
      btn.disabled = true; status.textContent = 'Sending…';
      try {
        const r = await fetch(endpoint, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error(r.status);
        form.reset(); status.textContent = 'Thank you, your message has been sent. We will reply soon.'; status.classList.add('ok');
      } catch (err) {
        status.textContent = 'Something went wrong sending your message. Please try again.'; status.classList.add('bad');
      } finally { btn.disabled = false; }
    });
  });

  const yr = $('#yr'); if (yr) yr.textContent = new Date().getFullYear();
})();
