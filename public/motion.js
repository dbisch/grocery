// Everything that moves or makes a sound. No knowledge of groceries in here, and nothing here ever
// blocks a tap: the page is already in its final state, and these only show how it got there.

export const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- springs ---------- */

// Sampled into CSS linear() curves, so CSS transitions and scripted animations share one feel.
function spring(duration, bounce) {
  const w = (2 * Math.PI) / duration;
  const z = 1 - bounce;
  const wd = w * Math.sqrt(1 - z * z);
  const at = (t) => (bounce ? 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t)) : 1 - Math.exp(-w * t) * (1 + w * t));
  const end = 7 / (z * w);
  const pts = Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : +at((end * i) / 40).toFixed(4)));
  return { duration: Math.round(end * 1000), easing: `linear(${pts.join(',')})` };
}
export const S = {
  smooth: spring(0.38, 0), // layout, sheets
  snappy: spring(0.32, 0.15), // selections, toasts
  bouncy: spring(0.42, 0.32), // rewards only
  travel: spring(0.58, 0.12), // a checked item on its way down the list
};
for (const [k, v] of Object.entries(S)) {
  document.documentElement.style.setProperty(`--${k}`, v.easing);
  document.documentElement.style.setProperty(`--${k}-t`, `${v.duration}ms`);
}

export function play(el, frames, s = S.smooth, opts = {}) {
  if (calm.matches) frames = Array.isArray(frames) ? frames.map(({ opacity = 1 }) => ({ opacity })) : { opacity: frames.opacity || [1, 1] };
  const a = el.animate(frames, { ...(calm.matches ? { duration: 160, easing: 'ease' } : s), ...opts });
  a.finished.catch(() => {});
  return a;
}

/* ---------- morph: update the page in place ---------- */

export function roll(el, next) {
  const up = parseFloat(next) >= parseFloat(el.textContent);
  el.textContent = next;
  if (!calm.matches) el.animate([{ transform: `translateY(${up ? 55 : -55}%)`, opacity: 0, filter: 'blur(2px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }], S.snappy);
}
function patch(a, b, anim) {
  if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
  const keep = a.hasAttribute('data-keep'); // position is owned by script
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(keep && name === 'style')) a.removeAttribute(name);
  if (a.nodeName === 'INPUT') { a.checked = b.hasAttribute('checked'); return; } // typed text is left alone
  if (a.nodeName === 'TEXTAREA') return;
  if (a.hasAttribute('data-roll')) { if (a.textContent !== b.textContent) (anim ? roll(a, b.textContent) : (a.textContent = b.textContent)); return; }
  walk(a, b, anim);
}
function walk(a, b, anim) {
  const olds = [...a.childNodes];
  const keyed = new Map(olds.filter((n) => n.dataset?.k).map((n) => [n.dataset.k, n]));
  const free = olds.filter((n) => !n.dataset?.k);
  const news = [...b.childNodes];
  const pairs = news.map((n) => {
    const k = n.dataset?.k;
    if (k) { const m = keyed.get(k); if (m && m.nodeName === n.nodeName) { keyed.delete(k); return m; } return null; }
    const i = free.findIndex((o) => o.nodeName === n.nodeName);
    return i < 0 ? null : free.splice(i, 1)[0];
  });
  for (const o of [...free, ...keyed.values()]) o.remove();
  // Move as little as possible: a field that's taken out and put back loses its cursor.
  let ref = a.firstChild;
  news.forEach((n, i) => {
    const m = pairs[i] || n;
    if (ref && m === ref.nextSibling && pairs.indexOf(ref) > i) ref = m; // the one in the way belongs further down
    if (m === ref) ref = ref.nextSibling; else a.insertBefore(m, ref);
    if (pairs[i]) patch(m, n, anim);
  });
}
export function morph(parent, html, anim = true) {
  const t = document.createElement('template');
  t.innerHTML = html;
  walk(parent, t.content, anim);
}

/* ---------- glide: everything slides to its new place ---------- */

const GLIDE = 'glide';
const near = (r) => r.bottom > -100 && r.top < innerHeight + 100;

// Runs `change`, then moves every keyed element from where it was on screen to where it is now.
// Interrupting is free: a second change picks everything up mid-flight. `hero` is the one element the
// change is about; it's handed to `lead` with the distance it has to cover. `leave` = 'sweep' for a clear-out,
// `enter` is told about anything new, and `wait` holds the others back a moment.
export function glide(root, change, { hero, lead, leave, enter, wait = 0 } = {}) {
  const how = { ...S.smooth, id: GLIDE, delay: wait, fill: 'backwards' };
  if (calm.matches) { change(); return; }
  const olds = new Map();
  for (const e of root.querySelectorAll('[data-k]')) olds.set(e.dataset.k, { e, r: e.getBoundingClientRect() });
  change();
  const now = [...root.querySelectorAll('[data-k]')];
  for (const e of now) for (const a of e.getAnimations({ subtree: false })) if (a.id === GLIDE) a.cancel();
  for (const p of root.querySelectorAll('.plate')) for (const a of p.getAnimations()) a.cancel();
  const rects = now.map((e) => e.getBoundingClientRect());
  const moved = new Map();
  now.forEach((e, i) => {
    const r = rects[i];
    const old = olds.get(e.dataset.k);
    olds.delete(e.dataset.k);
    const abs = old ? old.r.top - r.top : 0;
    const up = e.parentElement.closest('[data-k]');
    const d = abs - (moved.get(up) || 0); // a card that moves already carries its rows
    moved.set(e, old ? abs : moved.get(up) || 0);
    const plate = e.querySelector(':scope > .plate');
    if (plate && old && Math.abs(old.r.height - r.height) > 0.5) plate.animate([{ bottom: `${r.height - old.r.height}px` }, { bottom: 0 }], how);
    if (e.dataset.k === hero) { lead(e, d, r); return; }
    if (!old) { if (near(r)) { e.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], how); enter?.(e); } return; }
    if (Math.abs(d) > 0.5 && (near(r) || near(old.r))) e.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], how);
  });
  let n = 0;
  for (const { e, r } of olds.values()) if (near(r) && !e.isConnected && !e.contains(root)) ghost(e, r, leave === 'sweep' && e.matches('.row') ? n++ : -1);
}
// Something that left: its picture fades where it stood, already out of reach of any tap.
function ghost(e, r, sweep) {
  e.removeAttribute('data-k');
  e.setAttribute('aria-hidden', 'true');
  e.setAttribute('data-leaving', '');
  e.inert = true;
  e.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:4;pointer-events:none`;
  document.body.append(e);
  const a = sweep < 0 ? e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'ease-out', fill: 'forwards' })
    : e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-56px)' }], { duration: 260, delay: Math.min(sweep, 9) * 28, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'both' });
  a.finished.catch(() => {}).then(() => e.remove());
}

// Slide keyed children of a list from where they were to where they are now.
export const flip = (root, change) => glide(root, change);

// Slide the highlight in a tab bar or segmented control under the selected button.
export function placeThumbs(root) {
  for (const box of root.querySelectorAll('.seg, .tabs')) {
    const thumb = box.querySelector('.thumb');
    const on = box.querySelector('[aria-current], [aria-pressed=true]');
    if (!thumb) continue;
    thumb.style.opacity = on ? 1 : 0;
    if (!on) continue;
    if (!thumb.style.transform) { thumb.style.transition = 'none'; requestAnimationFrame(() => { thumb.style.transition = ''; }); }
    const wide = box.matches('.tabs') ? thumb.offsetWidth : on.offsetWidth;
    if (!box.matches('.tabs')) thumb.style.width = `${wide}px`;
    thumb.style.transform = `translateX(${on.offsetLeft + (on.offsetWidth - wide) / 2}px)`;
  }
}

/* ---------- rewards ---------- */

export const STRIPES = ['#2070d8', '#dd5b1f', '#12923a'];
// A few slanted strokes, like the ones in the logo, flick out from a point.
export function sparks(el, colors = STRIPES, n = 7, reach = 20, size = 9) {
  if (calm.matches) return;
  const r = el.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'sparks';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
  (el.closest('dialog') || document.body).append(box);
  const spin = Math.random() * 6;
  const runs = Array.from({ length: n }, (_, i) => {
    const d = document.createElement('i');
    const a = spin + (i / n) * 2 * Math.PI + (Math.random() - 0.5) * 0.4;
    const far = r.width / 2 + reach * (0.6 + Math.random() * 0.7);
    d.style.cssText = `background:${colors[i % colors.length]};height:${size}px;width:${Math.max(2.4, size / 3.4)}px`;
    box.append(d);
    const p = (k, s) => `translate(${Math.cos(a) * far * k}px, ${Math.sin(a) * far * k}px) rotate(28deg) scale(${s})`;
    return d.animate([{ transform: p(0.45, 0.2), opacity: 1, easing: 'cubic-bezier(.1,.7,.3,1)' }, { transform: p(0.95, 1), opacity: 1, offset: 0.5, easing: 'ease-in' }, { transform: p(1.15, 0.1), opacity: 0 }], { duration: 480 + reach * 5 }).finished;
  });
  Promise.allSettled(runs).then(() => box.remove());
}

/* ---------- sound ---------- */

let audio;
const NOTES = { check: [[1318, 0, 0.07], [1976, 0.05, 0.12]], uncheck: [[988, 0, 0.08]], pop: [[784, 0, 0.05]], done: [[784, 0, 0.16], [988, 0.09, 0.16], [1175, 0.18, 0.16], [1568, 0.27, 0.45]] };
export const sound = {
  on: false,
  play(name) {
    if (!this.on) return;
    try {
      if (!audio) {
        // "ambient" mixes with a podcast instead of stopping it, and respects the mute switch.
        if (navigator.audioSession) navigator.audioSession.type = 'ambient';
        audio = new AudioContext();
      }
      if (audio.state !== 'running') audio.resume();
      for (const [hz, at, len] of NOTES[name]) {
        const t = audio.currentTime + at;
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = 'sine';
        o.frequency.value = hz;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + len + 0.1);
      }
    } catch { /* sound is a nicety */ }
  },
};
