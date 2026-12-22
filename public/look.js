// The colour and glyph each zone wears, picked from the words in its name.
// More matching words win; on a tie, the word that comes first in the name does.
import { words } from './core.js';

// The same colour, deepened just enough for small white text to read on it (4.5:1 or better).
function fill(hex) {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const light = () => rgb.reduce((n, c, i) => n + [0.2126, 0.7152, 0.0722][i] * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), 0);
  while (1.05 / (light() + 0.05) < 4.6) rgb = rgb.map((c) => c * 0.98);
  return `rgb(${rgb.map((c) => Math.round(c * 255))})`;
}
const look = (icon, color) => ({ icon, color, fill: fill(color) });

const LOOKS = [
  ['bakery bread bagel', 'bread', '#c47a2c'],
  ['deli sandwich prepared', 'hamburger', '#e0607e'],
  ['meat butcher beef chicken', 'steak', '#dd4b45'],
  ['seafood fish shrimp', 'fish', '#e8705a'],
  ['produce vegetable fruit veggie garden salad', 'carrot', '#2fa04f'],
  ['dip cultured yogurt hummus', 'bowl-food', '#5b74e8'],
  ['cheese', 'cheese', '#e2a010'],
  ['milk egg dairy butter', 'milk', '#4a94e6'],
  ['frozen freezer ice', 'snowflake', '#1fa9cc'],
  ['international mexican taco rice asian ethnic', 'pepper', '#ec6a2a'],
  ['smoothie juice bar drink', 'orange-slice', '#a55ae0'],
  ['cracker cookie biscuit', 'cookie', '#a9713d'],
  ['condiment dressing broth sauce soup oil', 'bowl-steam', '#cf4a2d'],
  ['pasta italian noodle', 'cooking-pot', '#dd8a17'],
  ['chip pretzel popcorn', 'popcorn', '#ef9a1a'],
  ['coffee cereal breakfast tea', 'coffee', '#855a3b'],
  ['baking spice seasoning peanut flour', 'cake', '#c25d98'],
  ['paper toilet tissue', 'toilet-paper', '#5a77cf'],
  ['cleaning household laundry', 'spray-bottle', '#5a77cf'],
  ['water beverage soda', 'drop', '#2b86e0'],
  ['pantry dry canned grocery general', 'jar-label', '#8c7a4f'],
  ['snack candy nut', 'acorn', '#d9528f'],
  ['electronic tech', 'television', '#5f6b7e'],
  ['center aisle kitchen home seasonal clothing', 'house', '#77689c'],
  ['pharmacy health beauty personal medicine', 'pill', '#e0506a'],
  ['pet dog cat', 'paw-print', '#8d6c49'],
  ['baby kid', 'baby', '#35b0a2'],
  ['wine beer alcohol liquor', 'wine', '#94304f'],
  ['floral flower plant', 'flower', '#dc5fa6'],
].map(([m, icon, color]) => ({ m: new Set(words(m)), ...look(icon, color) }));

const NONE = look('question', '#f0a30a');
const PLAIN = look('basket', '#6d7a88');
const cache = new Map();

export function lookOf(zoneName) {
  if (!zoneName) return NONE;
  let hit = cache.get(zoneName);
  if (!hit) {
    const w = words(zoneName);
    let best = 0;
    hit = PLAIN;
    for (const l of LOOKS) {
      const at = w.findIndex((x) => l.m.has(x));
      if (at < 0) continue;
      const score = w.filter((x) => l.m.has(x)).length * 100 - at;
      if (score > best) { best = score; hit = l; }
    }
    cache.set(zoneName, hit);
  }
  return hit;
}
