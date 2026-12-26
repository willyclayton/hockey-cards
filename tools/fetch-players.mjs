// Rebuilds data/players.json from the NHL's public roster data: every player on
// an NHL roster from 1979-80 on. Takes a few minutes (about 1,200 small requests).
//   node tools/fetch-players.mjs
// Each row is [first, last, first season start year, last season start year or 0 if on a current roster, position].
import { writeFileSync } from 'node:fs';

const wait = ms => new Promise(r => setTimeout(r, ms)); let missed = 0;
const get = async url => { for (let i = 0; i < 5; i++) { try { const r = await fetch(url); if (r.status == 404) return null; if (r.ok) return await r.json() } catch {} await wait(2000 * (i + 1)) } missed++; console.log('skipped', url); return null };
const teams = [...new Set((await get('https://api.nhle.com/stats/rest/en/team'))?.data.map(t => t.triCode))], jobs = [];
if (!teams.length) throw new Error('could not read the team list');
for (const t of teams) for (const s of (await get(`https://api-web.nhle.com/v1/roster-season/${t}`)) || []) if (s >= 19791980) jobs.push([t, s]);
const latest = Math.max(...jobs.map(j => j[1])), players = new Map(); let done = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  for (let j; (j = jobs.pop());) {
    const r = await get(`https://api-web.nhle.com/v1/roster/${j[0]}/${j[1]}`), y = Math.floor(j[1] / 10000);
    for (const p of r ? [...r.forwards, ...r.defensemen, ...r.goalies] : []) {
      const o = players.get(p.id) || { first: p.firstName.default, last: p.lastName.default, pos: p.positionCode, a: y, b: y };
      o.a = Math.min(o.a, y); o.b = Math.max(o.b, y); players.set(p.id, o);
    }
    await wait(120);
    if (++done % 100 == 0) console.log(done, 'rosters,', players.size, 'players');
  }
}));
const now = Math.floor(latest / 10000), list = [...players.values()].sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first)).map(p => [p.first, p.last, p.a, p.b >= now ? 0 : p.b, p.pos]);
writeFileSync(new URL('../data/players.json', import.meta.url), JSON.stringify(list).replaceAll('],[', '],\n['));
console.log(`${list.length} players from ${done} rosters (${missed} skipped), seasons 1979-80 to ${now}-${String(now + 1).slice(2)}`);
