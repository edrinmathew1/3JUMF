/* 3J United Mission Federation — shared loading screen controller */
(() => {
  const doc = document.documentElement;
  const body = document.body;
  const loader = document.getElementById('loader');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const minVisible = reduce ? 250 : 900;
  const maxWait = 4000;
  const start = typeof window.__umfLoaderStart === 'number' ? window.__umfLoaderStart : performance.now();
  let closed = false;

  const finish = () => {
    if (!body.classList.contains('ready')) {
      requestAnimationFrame(() => body.classList.add('ready'));
    }
    window.dispatchEvent(new CustomEvent('umf:ready'));
  };

  if (!loader || !doc.classList.contains('show-loader')) {
    if (loader) loader.remove();
    doc.classList.remove('loading', 'show-loader');
    finish();
    return;
  }

  const cleanup = () => {
    if (loader.parentNode) loader.remove();
    doc.classList.remove('loading');
  };

  const hide = (immediate) => {
    if (closed) return;
    closed = true;
    clearTimeout(failsafe);
    finish();
    if (immediate || reduce) {
      cleanup();
      return;
    }
    loader.classList.add('out');
    const onEnd = (e) => {
      if (e && e.target !== loader) return;
      loader.removeEventListener('transitionend', onEnd);
      cleanup();
    };
    loader.addEventListener('transitionend', onEnd);
    setTimeout(cleanup, 650);
  };

  const scheduleHide = () => {
    const elapsed = performance.now() - start;
    const wait = Math.max(0, minVisible - elapsed);
    setTimeout(() => hide(false), wait);
  };

  const failsafeWait = Math.max(0, maxWait - (performance.now() - start));
  const failsafe = setTimeout(() => hide(true), failsafeWait);

  if (document.readyState === 'complete') {
    scheduleHide();
  } else {
    window.addEventListener('load', scheduleHide, { once: true });
  }
})();
