// Rebuilds data/cards.json, the card checklist.
//   node tools/build-cards.mjs <file-list.txt> [reference.json]
// file-list.txt is `git ls-tree -r --name-only HEAD` of github.com/jaredquinn88-byte/nhl-card-db,
// whose image filenames are <season>_<Set>_<number>_<Player>[_Front|_Back].jpg.
// reference.json is that repo's reference-data/Universal_NHL_Database.json (scraped,
// unverified); it only adds sets the filenames don't cover.
// Output: [[season, set, [[number, player], ...]], ...]
import { readFileSync, writeFileSync } from 'node:fs';

const [list, ref] = process.argv.slice(2), sets = new Map();
const isNum = t => /^(#.+|NNO|[A-Za-z]{0,4}-?\d+[A-Za-z]{0,3}(-[A-Za-z0-9]+)?)$/.test(t);
const clean = n => n.replace(/^#/, '').replace(/^0+(?=\d)/, '');
const add = (season, set, num, player, src) => {
  set = set.replace(/\s+-$/, '').replace(/\s+/g, ' ').trim(); player = player.replace(/\s+/g, ' ').trim();
  if (!/^(19|20)\d{2}(-\d{2})?$/.test(season) || !set || !player || /^(card|set name)$/i.test(player)) return;
  const k = season + '|' + set; if (!sets.has(k)) sets.set(k, { season, set, src, cards: new Map() });
  const s = sets.get(k); if (s.src == src) s.cards.set(clean(num) + '|' + player.toLowerCase(), [num == 'NNO' ? '' : clean(num), player]);
};
for (const f of readFileSync(list, 'utf8').split('\n')) {
  const m = f.match(/([^/]+?)(?:_(?:Front|Back))?\.(?:jpe?g|png|webp)$/i); if (!m || f.startsWith('test-scans/') || f.startsWith('_review/')) continue;
  const t = m[1].split('_'); let i = 2; while (i < t.length && !isNum(t[i])) i++;
  if (i < t.length - 1) add(t[0], t.slice(1, i).join(' '), t[i], t.slice(i + 1).join(' '), 'img');
}
if (ref) for (const r of JSON.parse(readFileSync(ref, 'utf8'))) {
  const m = String(r.master_set || '').match(/^(\d{4}(?:-\d{2})?)\s+(.+)$/); if (!m || !r.player || !r.card_num) continue;
  add(m[1], /^MVP$|^Series|^Tim Hortons/.test(m[2]) ? 'Upper Deck ' + m[2] : m[2], String(r.card_num), String(r.player), 'ref');
}
const out = [...sets.values()].filter(s => s.cards.size >= 5).sort((a, b) => a.season.localeCompare(b.season) || a.set.localeCompare(b.set))
  .map(s => [s.season, s.set, [...s.cards.values()].sort((a, b) => (parseInt(a[0]) || 1e9) - (parseInt(b[0]) || 1e9) || a[0].localeCompare(b[0]))]);
writeFileSync(new URL('../data/cards.json', import.meta.url), '[' + out.map(s => JSON.stringify(s)).join(',\n') + ']');
console.log(`${out.reduce((a, s) => a + s[2].length, 0)} cards in ${out.length} sets`);
for (const s of out) console.log(' ', s[0], s[1], s[2].length);
