// The icon and colour each zone wears, picked from the words in its name.
// More matching words win; on a tie, the word that comes first in the name does.
import { words } from './words.js';

const LOOKS = [
  ['bakery bread bagel', 'croissant', '#c47a2c'],
  ['deli sandwich prepared', 'sandwich', '#e0607e'],
  ['meat butcher beef chicken', 'beef', '#dd4b45'],
  ['seafood fish shrimp', 'fish', '#e8705a'],
  ['produce vegetable fruit veggie garden salad', 'carrot', '#12923a'],
  ['dip cultured yogurt hummus', 'ice-cream-bowl', '#5b74e8'],
  ['cheese', 'cheese', '#e2a010'],
  ['milk egg dairy butter', 'milk', '#2070d8'],
  ['frozen freezer ice', 'snowflake', '#1fa9cc'],
  ['international mexican taco rice asian ethnic', 'globe', '#dd5b1f'],
  ['smoothie juice bar drink', 'cup-soda', '#a55ae0'],
  ['cracker cookie biscuit', 'cookie', '#a9713d'],
  ['condiment dressing broth sauce soup oil', 'soup', '#cf4a2d'],
  ['pasta italian noodle', 'cooking-pot', '#dd8a17'],
  ['chip pretzel popcorn', 'popcorn', '#ef9a1a'],
  ['coffee cereal breakfast tea', 'coffee', '#855a3b'],
  ['baking spice seasoning peanut flour', 'cake-slice', '#c25d98'],
  ['paper toilet tissue cleaning household laundry', 'spray-can', '#5a77cf'],
  ['water beverage soda', 'glass-water', '#2b86e0'],
  ['pantry dry canned grocery general', 'package-open', '#8c7a4f'],
  ['snack candy nut', 'nut', '#d9528f'],
  ['electronic tech', 'tv', '#5f6b7e'],
  ['center aisle kitchen home seasonal clothing', 'lamp', '#77689c'],
  ['pharmacy health beauty personal medicine', 'pill', '#e0506a'],
  ['pet dog cat', 'paw-print', '#8d6c49'],
  ['baby kid', 'baby', '#35b0a2'],
  ['wine beer alcohol liquor', 'wine', '#94304f'],
  ['floral flower plant', 'flower-2', '#dc5fa6'],
].map(([m, icon, color]) => ({ m: new Set(words(m)), icon, color }));

const NONE = { icon: 'circle-help', color: '#dd5b1f' };
const PLAIN = { icon: 'tag', color: '#8b8f95' };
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
// "Refrigerated Dips & Cultured Dairy" -> "Dips", for the small label on a row.
export const short = (zoneName) => zoneName.split(/\s*[&,/]\s*/)[0].replace(/^(?:Refrigerated|General|Raw|Fresh)\s+(?=\S)/i, '');
