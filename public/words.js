// Turns names into comparable words: "Strawberries" and "strawberry" come out the same.
function stem(w) {
  if (w.length < 3) return w;
  if (/(ies|ie)$/.test(w)) return w.replace(/(ies|ie)$/, 'i');
  if (/y$/.test(w) && !/[aeiou]y$/.test(w)) return w.slice(0, -1) + 'i';
  if (/(ch|sh|x|ss|zz|o)es$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}
export const plain = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f'’‘`]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}%]+/gu, ' ').trim().split(' ').filter(Boolean);
export const words = (s) => plain(s).map(stem);
export const norm = (s) => words(s).join('-');

// How many slips of the finger apart two words are. Swapping two neighbours counts as one.
export function slips(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}
// Close enough to be a typo. Short words get less slack, and nearly everyone gets the first letter right.
export function typo(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 4 || (a[0] !== b[0] && !(a[0] === b[1] && a[1] === b[0]))) return false;
  const max = n < 6 ? 1 : n < 11 ? 2 : 3;
  return slips(a, b, max) <= max;
}
