/* MOYEN HILLS — the drop page (/drop).
 * The password is checked by Cloudflare + the database (worker.js, supabase/drop.sql), not here:
 * this file only sends it and shows the answer. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const t = window.mhT || ((s) => s);
  const body = document.body;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Headline: split into letters so they can rise in one after another */
  const title = $('[data-drop-title]');
  if (title) {
    const text = title.textContent.trim();
    title.setAttribute('aria-label', text);
    title.textContent = '';
    let i = 0;
    text.split(' ').forEach((word, wi) => {
      if (wi) title.append(' ');
      const w = document.createElement('span');
      w.className = 'w';
      w.setAttribute('aria-hidden', 'true');
      for (const ch of word) {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        c.style.setProperty('--i', i++);
        w.append(c);
      }
      title.append(w);
    });
  }

  /* Keep the headline on one line: shrink it to fit the column on narrow phones */
  const fit = () => {
    if (!title) return;
    title.style.fontSize = '';
    const room = title.parentElement.clientWidth;
    const need = title.scrollWidth;
    if (need > room) {
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.floor(size * (room / need) * 0.98)}px`;
    }
  };
  const start = () => { fit(); requestAnimationFrame(() => body.classList.add('is-ready')); };
  (document.fonts?.ready || Promise.resolve()).then(start, start);
  setTimeout(() => body.classList.add('is-ready'), 1500); // never stay hidden
  addEventListener('resize', fit);

  /* Background: a video if one is set, otherwise the photos take turns */
  const media = $('[data-drop-media]');
  if (media?.dataset.video) {
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, autoplay: !still, playsInline: true, src: media.dataset.video });
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.addEventListener('playing', () => media.querySelectorAll('.drop__slide').forEach((s) => s.remove()), { once: true });
    media.append(v);
  } else if (media) {
    const slides = [...media.querySelectorAll('.drop__slide')];
    let at = 0;
    if (slides.length > 1) {
      setInterval(() => {
        if (document.hidden) return;
        const prev = slides[at];
        at = (at + 1) % slides.length;
        slides[at].classList.add('is-on');
        // Fade the old one out once the new one is in, and reset its zoom for next time
        setTimeout(() => prev.classList.remove('is-on'), 1600);
      }, still ? 8000 : 5600);
    }
  }

  /* SIGN-UP TO SKIP THE LINE: the same Brevo list as "Join the Hills family" (double opt-in) */
  const sub = $('[data-drop-sub]');
  sub?.addEventListener('submit', async (e) => {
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
  const eye = $('[data-eye]');
  const field = pass?.password;
  const next = (() => {
    const n = new URLSearchParams(location.search).get('next') || '/';
    return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') && !n.startsWith('/drop') ? n : '/';
  })();

  const say = (text) => {
    invalid.textContent = text;
    pass.classList.add('is-wrong');
    pass.classList.remove('is-shake');
    void pass.offsetWidth; // restart the shake
    pass.classList.add('is-shake');
    navigator.vibrate?.(60);
  };

  eye?.addEventListener('click', () => {
    const show = field.type === 'password';
    field.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', t(show ? 'Hide password' : 'Show password'));
    field.focus();
  });
  field?.addEventListener('input', () => { invalid.textContent = ''; pass.classList.remove('is-wrong'); });

  pass?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = field.value;
    if (!value.trim()) { say(t('INVALID PASSWORD')); field.focus(); return; }
    const button = pass.querySelector('.drop__enter');
    button.disabled = true;
    try {
      const res = await fetch('/drop', {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ password: value }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) {
        invalid.textContent = '';
        pass.classList.remove('is-wrong');
        pass.classList.add('is-ok');
        field.blur();
        body.classList.add('is-in');
        setTimeout(() => location.replace(next), still ? 250 : 1100);
        return;
      }
      if (res.status === 429) say(t('TOO MANY TRIES. WAIT A FEW MINUTES'));
      else if (res.status >= 500) say(t('SOMETHING WENT WRONG. TRY AGAIN'));
      else say(t('INVALID PASSWORD'));
      field.select();
    } catch {
      say(t('NO CONNECTION. TRY AGAIN'));
    } finally {
      button.disabled = false;
    }
  });
})();
