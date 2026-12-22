// What to do with something Alexa heard. No network in here, so it can be tested with `npm test`.
import * as core from '../public/core.js';

const COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, 'a couple of': 2, 'a couple': 2, 'couple of': 2 };
const reCount = new RegExp(`^(${Object.keys(COUNT).join('|')})\\s+(\\S.*s)$`, 'i');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "two avocados" -> 2 x Avocados. "a gallon of milk" -> Milk, "1 gallon". "eggs from Costco" -> Eggs, at Costco.
export function hear(text, stores) {
  let s = String(text).replace(/\s+/g, ' ').trim();
  let store = null;
  for (const x of stores) {
    const m = s.match(new RegExp(`^(.+?) (?:from|at) (?:the )?${escape(x.name)}(?:'?s)?$`, 'i'));
    if (m) { s = m[1]; store = x.slug; break; }
  }
  s = s.replace(/^(?:one|1) ?percent\b/i, '1%').replace(/^(?:two|2) ?percent\b/i, '2%').replace(/^(?:some|more|the) (?=\S)/i, '');
  const n = s.match(reCount);
  if (n && !/^musketeers$/i.test(n[2])) s = `${COUNT[n[1].toLowerCase()]} ${n[2]}`;
  else if (/^(?:an? )?(?:dozen |\p{L}+ of )/iu.test(s)) {
    const one = core.parseEntry(`1 ${s.replace(/^an? /i, '')}`);
    if (one.note) return { ...one, qty: null, store }; // a real measure, unlike "cream of mushroom soup"
  }
  const e = core.parseEntry(s.replace(/^an? (?=\p{L}{2})/iu, ''));
  return { ...e, store };
}

// Where it goes: the store it's already on the list for, else the only store you've bought it at,
// else a store that knows it. New things go to the first store.
export function pickStore(db, name) {
  const all = core.stores(db);
  const known = all.map((s) => ({ slug: s.slug, f: db.recs[core.itemId(s.slug, name)]?.f })).filter((x) => x.f?.name && !x.f.del);
  const waiting = known.find((x) => x.f.on && !x.f.done);
  if (waiting) return waiting.slug;
  const bought = known.filter((x) => core.buys(x.f).length);
  if (bought.length === 1) return bought[0].slug;
  return (known.find((x) => x.slug === all[0]?.slug) || known[0] || all[0])?.slug;
}

// Asking for milk twice in a week means someone forgot, not that you want two. Only an
// amount said out loud changes the quantity of something already on the list.
export function addSpoken(db, text, { store, qty } = {}) {
  const e = hear(text, core.stores(db));
  if (!core.norm(e.name)) return null;
  const amount = e.qty || (Number.isInteger(qty) && qty > 1 && qty < 100 ? qty : null);
  const slug = e.store || (core.stores(db).some((s) => s.slug === store) ? store : null) || pickStore(db, e.name);
  if (!slug) return null;
  const id = core.itemId(slug, e.name);
  const cur = db.recs[id]?.f;
  const shop = db.recs[`s:${slug}`].f.name;
  if (cur?.name && !cur.del && cur.on && !cur.done) {
    if (amount > (cur.qty || 1)) core.commit(db, [[id, { qty: amount }]]);
    return { id, name: cur.name, shop, status: 'already' };
  }
  const r = core.addItem(db, slug, { name: e.name, qty: amount, note: e.note });
  return { id, name: r.name, shop, status: 'added' };
}

// Which Alexa lists to watch. The normal shopping list goes anywhere; a list named after a store goes to that store.
const PLAIN = new Set(core.words('shop shopping grocery groceries list my our the'));
export function watch(lists, stores) {
  const out = [];
  for (const l of lists) {
    if (l.type === 'TODO') continue;
    const own = core.words(l.name).filter((w) => !PLAIN.has(w)).join(' ');
    const store = own && stores.find((s) => core.words(s.name).filter((w) => !PLAIN.has(w)).join(' ') === own);
    if (store) out.push({ ...l, store: store.slug, label: `${l.name} list` });
    else if (!own && (l.name || l.type === 'SHOP')) out.push({ ...l, store: null, label: 'Shopping list' });
  }
  return out;
}
