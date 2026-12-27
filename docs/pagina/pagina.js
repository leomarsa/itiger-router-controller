// Menu
{
  const bar = document.getElementById('bar'), burger = bar.querySelector('.burger');
  const has = bar.querySelector('.has'), drop = has.querySelector('.drop'), lang = bar.querySelector('.lang');
  const mouse = matchMedia('(hover: hover) and (min-width: 1021px)');
  const list = (open) => { has.classList.toggle('open', open); drop.setAttribute('aria-expanded', open); };
  const menu = (open) => { bar.classList.toggle('menu', open); burger.setAttribute('aria-expanded', open); if (!open) list(false); };

  const scrolled = () => bar.classList.toggle('off', scrollY > 24);
  addEventListener('scroll', scrolled, { passive: true });
  scrolled();

  burger.addEventListener('click', () => { lang.open = false; menu(!bar.classList.contains('menu')); });
  drop.addEventListener('click', () => list(mouse.matches || !has.classList.contains('open')));
  // With the keyboard the same button also closes the list.
  drop.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    list(!has.classList.contains('open'));
  });
  has.addEventListener('pointerenter', (e) => { if (mouse.matches && e.pointerType === 'mouse') { lang.open = false; list(true); } });
  has.addEventListener('pointerleave', (e) => { if (mouse.matches && e.pointerType === 'mouse') list(false); });
  has.addEventListener('focusout', (e) => { if (mouse.matches && !has.contains(e.relatedTarget)) list(false); });
  bar.querySelectorAll('nav a').forEach((a) => a.addEventListener('click', () => menu(false)));
  document.addEventListener('click', (e) => { if (!lang.contains(e.target)) lang.open = false; if (!bar.contains(e.target)) menu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (lang.open) { lang.open = false; lang.querySelector('summary').focus(); }
    if (bar.classList.contains('menu')) burger.focus();
    else if (has.classList.contains('open')) drop.focus();
    menu(false);
  });

  // The highlight follows the pointer and rests on the section being read.
  const links = bar.querySelector('.links'), items = [...links.children];
  const glide = links.appendChild(Object.assign(document.createElement('li'), { className: 'glide', ariaHidden: 'true' }));
  let reading = null;
  const rest = (li) => {
    glide.style.opacity = li ? 1 : 0;
    if (li) { glide.style.width = `${li.offsetWidth}px`; glide.style.transform = `translateX(${li.offsetLeft}px)`; }
  };
  items.forEach((li) => li.addEventListener('pointerenter', () => rest(li)));
  links.addEventListener('pointerleave', () => rest(reading));
  addEventListener('resize', () => rest(reading));
  const sections = new Map();
  for (const li of items) {
    const hash = li.querySelector('a').hash, target = hash && document.querySelector(hash);
    if (target) sections.set(target, li);
  }
  const mark = () => {
    let now = null;
    for (const [target, li] of sections) {
      const { top, bottom } = target.getBoundingClientRect();
      if (top < innerHeight * 0.4 && bottom > innerHeight * 0.4) now = li;
    }
    if (now === reading) return;
    reading?.querySelector('a').removeAttribute('aria-current');
    reading = now;
    reading?.querySelector('a').setAttribute('aria-current', 'true');
    if (!links.matches(':hover')) rest(reading);
  };
  addEventListener('scroll', mark, { passive: true });
  mark();
}

// Banner: the module screens, in a new random order at each visit
{
  const hero = document.getElementById('top'), now = hero.querySelector('.now'), ticks = hero.querySelector('.ticks');
  const pause = ticks.querySelector('.pause');
  const slides = [...hero.querySelectorAll('.stage > img')];
  for (let i = slides.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [slides[i], slides[j]] = [slides[j], slides[i]];
  }
  const load = (img) => { if (!img.src) img.src = img.dataset.src; return img.decode().catch(() => {}); };
  const still = (on) => {
    hero.classList.toggle('still', on);
    pause.setAttribute('aria-label', on ? pause.dataset.play : pause.dataset.pause);
  };
  let current = -1, wanted = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const show = async (n) => {
    if (n === current) return;
    wanted = n;
    await load(slides[n]);
    if (wanted !== n || n === current) return;
    slides.forEach((s, i) => { s.classList.toggle('was', i === current); s.classList.toggle('on', i === n); s.classList.toggle('first', current < 0); });
    current = n;
    buttons.forEach((b, i) => b.toggleAttribute('aria-current', i === n));
    const b = buttons[n];
    tabs.scrollTo({ left: b.offsetLeft - (tabs.clientWidth - b.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
    load(slides[(n + 1) % slides.length]);
  };
  const tabs = ticks.appendChild(Object.assign(document.createElement('div'), { className: 'tabs' }));
  const buttons = slides.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', `${ticks.dataset.show}: ${s.dataset.name}`);
    b.append(s.dataset.name, document.createElement('span'));
    b.addEventListener('click', () => show(i));
    tabs.append(b);
    return b;
  });
  // The bar that fills up is the clock: when it is full, the next screen comes in.
  ticks.addEventListener('animationend', () => show((current + 1) % slides.length));
  pause.addEventListener('click', () => still(!hero.classList.contains('still')));
  if (calm) { still(true); pause.hidden = true; }
  now.hidden = false;
  show(0);
}

// The list of modules: all, ours, or the original project's
{
  const pick = document.querySelector('.pick'), groups = document.querySelector('.groups');
  const buttons = [...pick.querySelectorAll('button')];
  pick.addEventListener('click', (e) => {
    const show = e.target.closest('button')?.dataset.show;
    if (show === undefined) return;
    buttons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.show === show));
    groups.classList.toggle('only-ours', show === 'ours');
    groups.classList.toggle('only-base', show === 'base');
    for (const s of groups.children) s.hidden = Boolean(show) && !s.querySelector(show === 'ours' ? '.ours' : 'li:not(.ours)');
  });
  pick.hidden = false;
}

// A screen opens larger, over the page
{
  const box = Object.assign(document.createElement('dialog'), { className: 'zoom' });
  const big = box.appendChild(new Image());
  const close = box.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: '\u00d7', ariaLabel: 'Esc' }));
  document.body.append(box);
  close.addEventListener('click', () => box.close());
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-zoom]');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    big.src = link.href;
    big.alt = link.querySelector('img').alt;
    box.showModal();
  });
}

// Copy the install command
{
  const button = document.getElementById('copy'), code = document.getElementById('cmd');
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = button.dataset.done;
    } catch {
      getSelection().selectAllChildren(code);
      button.textContent = button.dataset.manual;
    }
    setTimeout(() => { button.textContent = label; }, 2000);
  });
}

// The tiger comes up from behind the contact card when it is scrolled into view
{
  const host = document.querySelector('.host');
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    host.classList.add('hide');
    new IntersectionObserver(([e], seen) => {
      if (!e.isIntersecting) return;
      host.classList.remove('hide');
      seen.disconnect();
    }, { threshold: 0.45 }).observe(host);
  }
}

// The tiger in the footer follows the pointer with its eyes
{
  const tiger = document.querySelector('.tiger'), eyes = tiger.querySelector('.eyes');
  addEventListener('pointermove', (e) => {
    const r = tiger.getBoundingClientRect();
    if (r.top > innerHeight || r.bottom < 0) return;
    const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height * 0.78), d = Math.hypot(x, y) || 1;
    const reach = Math.min(1.5, d / 120);
    eyes.style.transform = `translate(${(x / d) * reach}px, ${(y / d) * reach}px)`;
  }, { passive: true });
}
