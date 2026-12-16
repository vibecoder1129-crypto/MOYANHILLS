/* MOYEN HILLS — the drop page (/drop).
 * The password is checked by Cloudflare + the database (worker.js, supabase/drop.sql), not here:
 * this file only sends it and shows the answer. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const t = window.mhT || ((s) => s);

  /* Keep the headline on one line on narrow phones */
  const title = $('[data-drop-title]');
  const fit = () => {
    title.style.fontSize = '';
    const room = title.parentElement.clientWidth;
    if (title.scrollWidth > room) title.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(title).fontSize) * (room / title.scrollWidth))}px`;
  };
  (document.fonts?.ready || Promise.resolve()).then(fit, fit);
  addEventListener('resize', fit);

  /* Optional video background (data-video on .drop__media) */
  const media = $('[data-drop-media]');
  if (media?.dataset.video) {
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, autoplay: true, playsInline: true, src: media.dataset.video });
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.addEventListener('playing', () => media.querySelector('img')?.remove(), { once: true });
    media.append(v);
  }

  /* SIGN-UP TO SKIP THE LINE: the same Brevo list as "Join the Hills family" (double opt-in) */
  const sub = $('[data-drop-sub]');
  sub.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = sub.email;
    const msg = $('[data-sub-msg]', sub);
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = t('Enter a valid email address.'); input.focus(); return; }
    const formUrl = window.MH_CATALOG?.settings?.newsletterForm;
    if (!formUrl) { msg.textContent = t('Sign-ups open soon.'); return; }
    const button = sub.querySelector('button');
    button.disabled = true;
    msg.textContent = t('Joining…');
    const data = new FormData();
    data.append('EMAIL', email);
    data.append('email_address_check', ''); // Brevo's own bot trap, must stay empty
    data.append('locale', window.mhLang === 'lv' ? 'lv' : 'en');
    const done = () => { sub.reset(); msg.textContent = t('Almost there: check your inbox and tap the link to confirm. Didn’t get it within a few minutes? Check your spam or promotions folder.'); };
    try {
      const res = await fetch(`${formUrl}?isAjax=1`, { method: 'POST', body: data });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.success === false) throw new Error(out.message || res.status);
      done();
    } catch (err) {
      if (err instanceof TypeError) {
        // Brevo could not be reached from the page: send the form the plain way, in a new tab
        const f = document.createElement('form');
        Object.assign(f, { method: 'POST', action: formUrl, target: '_blank', hidden: true });
        for (const [k, v] of data) f.append(Object.assign(document.createElement('input'), { type: 'hidden', name: k, value: v }));
        document.body.append(f);
        f.submit();
        f.remove();
        done();
      } else {
        msg.textContent = t('That did not go through. Check the address and try again.');
      }
    } finally {
      button.disabled = false;
    }
  });

  /* ENTER PASSWORD */
  const pass = $('[data-drop-pass]');
  const invalid = $('[data-invalid]');
  const field = pass.password;
  const next = (() => {
    const n = new URLSearchParams(location.search).get('next') || '/';
    return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') && !n.startsWith('/drop') ? n : '/';
  })();

  field.addEventListener('input', () => { invalid.textContent = ''; });
  pass.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!field.value.trim()) { invalid.textContent = t('INVALID PASSWORD'); field.focus(); return; }
    const button = pass.querySelector('.drop__enter');
    button.disabled = true;
    try {
      const res = await fetch('/drop', {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ password: field.value }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) { location.replace(next); return; }
      if (res.status === 429) invalid.textContent = t('TOO MANY TRIES. WAIT A FEW MINUTES');
      else if (res.status >= 500) invalid.textContent = t('SOMETHING WENT WRONG. TRY AGAIN');
      else invalid.textContent = t('INVALID PASSWORD');
      field.select();
    } catch {
      invalid.textContent = t('NO CONNECTION. TRY AGAIN');
    } finally {
      button.disabled = false;
    }
  });
})();
