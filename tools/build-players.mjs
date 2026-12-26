// Rebuilds data/players.json from two open data sets.
//   node tools/build-players.mjs <hockey-databank>/Master.csv <nhl-analytics-open-data>/data/players.csv
// Each row is [first, last, first NHL season start year, last NHL season start year or 0 if recent, position]. A first year of 0 means a recent player with no start year on file..
import { readFileSync, writeFileSync } from 'node:fs';

const csv = (file, enc) => {
  const rows = readFileSync(file, enc).split(/\r?\n/).filter(Boolean).map(l => { const o = []; l.replace(/("([^"]|"")*"|[^,]*)(,|$)/g, (m, v) => (o.push(v.replace(/^"|"$/g, '').replace(/""/g, '"')), '')); return o });
  const head = rows.shift(); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
};
const key = (f, l) => (f + ' ' + l).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const [master, recent] = process.argv.slice(2), out = new Map();
for (const p of csv(master, 'latin1')) {
  if (!p.lastNHL || +p.lastNHL < 1979 || !p.firstName || !p.lastName) continue;
  out.set(key(p.firstName, p.lastName) + p.firstNHL, [p.firstName, p.lastName, +p.firstNHL, +p.lastNHL, p.pos.slice(0, 1)]);
}
const older = out.size; let added = 0;
for (const p of csv(recent, 'utf8')) {
  if (!p.first_name || !p.last_name) continue;
  const k = key(p.first_name, p.last_name), hit = [...out.entries()].find(([id, v]) => id.startsWith(k) && id.slice(k.length).match(/^\d+$/) && v[3] >= 2010);
  if (hit) hit[1][3] = 0; else { out.set(k + 'new', [p.first_name, p.last_name, 0, 0, p.position.slice(0, 1)]); added++ }
}
const list = [...out.values()].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
writeFileSync(new URL('../data/players.json', import.meta.url), JSON.stringify(list).replaceAll('],[', '],\n['));
console.log(`${list.length} players: ${older} from the Hockey Databank, ${added} more from Puck Nightly`);
