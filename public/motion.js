// Everything that moves, ticks or makes a sound. No knowledge of groceries in here.

export const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- springs ---------- */

// Apple's own parameters (WWDC23 "Animate with springs"): mass 1, stiffness (2π/duration)²,
// damping 4π(1-bounce)/duration. Sampled into a CSS linear() curve so that CSS transitions
// and scripted animations share exactly the same feel.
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

/* ---------- morph: update the page in place, animating what comes and goes ---------- */

const leaving = (n) => n.nodeType === 1 && n.hasAttribute('data-leaving');
const flat = { height: 0, minHeight: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, opacity: 0 };
const full = (el) => {
  const c = getComputedStyle(el);
  return { height: `${el.offsetHeight}px`, minHeight: 0, marginTop: c.marginTop, marginBottom: c.marginBottom, paddingTop: c.paddingTop, paddingBottom: c.paddingBottom, opacity: 1 };
};
const px = Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, k === 'opacity' ? v : `${v}px`]));

function leave(el, anim) {
  if (!anim || !el.dataset?.k || !el.offsetHeight) { el.remove(); return; }
  const from = full(el);
  el.setAttribute('data-leaving', '');
  el.inert = true;
  el.style.overflow = 'clip';
  const a = calm.matches ? el.animate([{ opacity: 1 }, { opacity: 0 }], 120) : el.animate([{ ...from, minHeight: '0px' }, px], S.smooth);
  a.finished.then(() => el.remove(), () => el.remove());
}
function enter(el, anim) {
  if (!anim || !el.dataset?.k || !el.offsetHeight) return;
  if (calm.matches) { el.animate([{ opacity: 0 }, { opacity: 1 }], 160); return; }
  const to = full(el);
  el.style.overflow = 'clip';
  el.animate([px, { ...to, minHeight: '0px' }], S.smooth).finished.catch(() => {}).then(() => { el.style.overflow = ''; });
}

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
  if (a.nodeName === 'INPUT') { a.checked = b.hasAttribute('checked'); return; }
  if (a.nodeName === 'TEXTAREA') return;
  if (a.hasAttribute('data-roll')) { if (a.textContent !== b.textContent) (anim ? roll(a, b.textContent) : (a.textContent = b.textContent)); return; }
  walk(a, b, anim);
}
function walk(a, b, anim) {
  const olds = [...a.childNodes].filter((n) => !leaving(n));
  const keyed = new Map(olds.filter((n) => n.dataset?.k).map((n) => [n.dataset.k, n]));
  const free = olds.filter((n) => !n.dataset?.k);
  const news = [...b.childNodes];
  const pairs = news.map((n) => {
    const k = n.dataset?.k;
    if (k) { const m = keyed.get(k); if (m && m.nodeName === n.nodeName) { keyed.delete(k); return m; } return null; }
    const i = free.findIndex((o) => o.nodeName === n.nodeName);
    return i < 0 ? null : free.splice(i, 1)[0];
  });
  for (const o of [...free, ...keyed.values()]) leave(o, anim);
  let prev = null;
  news.forEach((n, i) => {
    let ref = prev ? prev.nextSibling : a.firstChild;
    while (ref && leaving(ref)) ref = ref.nextSibling;
    const m = pairs[i] || n;
    if (m !== ref) a.insertBefore(m, ref);
    if (pairs[i]) patch(m, n, anim); else enter(m, anim);
    prev = m;
  });
}
export function morph(parent, html, anim = true) {
  const t = document.createElement('template');
  t.innerHTML = html;
  walk(parent, t.content, anim);
}

// Slide keyed children from where they were to where they are now.
export function flip(root, change) {
  const at = new Map([...root.querySelectorAll('[data-k]')].map((e) => [e.dataset.k, e.getBoundingClientRect().top]));
  change();
  for (const e of root.querySelectorAll('[data-k]')) {
    const d = (at.get(e.dataset.k) ?? NaN) - e.getBoundingClientRect().top;
    if (d) play(e, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], S.smooth);
  }
}

// Slide the highlight in a tab bar or segmented control under the selected button.
export function placeThumbs(root) {
  for (const box of root.querySelectorAll('.seg')) {
    const thumb = box.querySelector('.thumb');
    const on = box.querySelector('[aria-current], [aria-pressed=true]');
    if (!thumb) continue;
    thumb.style.opacity = on ? 1 : 0;
    if (!on) continue;
    if (!thumb.style.width) { thumb.style.transition = 'none'; requestAnimationFrame(() => { thumb.style.transition = ''; }); }
    thumb.style.width = `${on.offsetWidth}px`;
    thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  }
}

/* ---------- rewards ---------- */

export function burst(el, color, n = 8, reach = 17, size = 6) {
  if (calm.matches) return;
  const r = el.getBoundingClientRect();
  const host = el.closest('dialog') || document.body;
  const box = document.createElement('div');
  box.className = 'burst';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
  host.append(box);
  const colors = [].concat(color);
  const spin = Math.random() * 6;
  const runs = Array.from({ length: n }, (_, i) => {
    const d = document.createElement('i');
    const a = spin + (i / n) * 2 * Math.PI + (Math.random() - 0.5) * 0.5;
    const far = r.width / 2 + reach * (0.6 + Math.random() * 0.6);
    d.style.cssText = `background:${colors[i % colors.length]};width:${size}px;height:${size}px`;
    box.append(d);
    const p = (k, s) => `translate(${Math.cos(a) * far * k}px, ${Math.sin(a) * far * k}px) scale(${s})`;
    return d.animate([{ transform: p(0.4, 0.3), opacity: 1, easing: 'cubic-bezier(.1,.7,.3,1)' }, { transform: p(0.95, 1), opacity: 1, offset: 0.5, easing: 'ease-in' }, { transform: p(1.12, 0), opacity: 0.6 }], { duration: 520 + reach * 5 }).finished;
  });
  Promise.allSettled(runs).then(() => box.remove());
}

/* ---------- touch and sound ---------- */

// iPhones have no vibration API, but a switch control ticks when toggled. Things you toggle
// (checkboxes, usuals) are real switches, so the finger itself fires it. For plain buttons this
// nudges a hidden switch, which iOS 18 to 26.4 honours; elsewhere it does nothing.
const nudge = document.createElement('label');
nudge.className = 'nudge';
nudge.setAttribute('aria-hidden', 'true');
nudge.innerHTML = '<input type="checkbox" switch tabindex="-1">';
export const realSwitch = 'switch' in HTMLInputElement.prototype;
document.documentElement.classList.toggle('native-switch', realSwitch);
export function tap() {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  if (realSwitch) { if (!nudge.isConnected) document.body.append(nudge); nudge.click(); } else navigator.vibrate?.(8);
}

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
