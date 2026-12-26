// Turns OCR output for one card into a best-guess card name.
// Only reports what is printed: nothing here fills in a set, number or year
// that the OCR didn't see. Every result is a guess the user confirms.

const SETS = ['Upper Deck', 'O-Pee-Chee', 'Topps', 'Parkhurst', 'Pro Set', 'Fleer', 'Donruss', 'Bowman', 'Pinnacle', 'Panini', 'SP Authentic', 'SPx', 'SkyBox', 'Black Diamond', 'Artifacts', 'Synergy', 'Trilogy', 'Tim Hortons', 'Metal Universe', 'Stadium Club', 'Leaf', 'Score'];
const CASED = new Set(['Leaf', 'Score']); // everyday words: only count when printed as a name
const NOT_NAMES = /\b(future|superstar|superstars|star|all|first|second|award|winner|trophy|draft|pick|prospect|prospects|checklist|leaders|leader|highlight|highlights|record|breaker|mint|better|upper|deck|chee|topps|parkhurst|fleer|donruss|bowman|pinnacle|panini|skybox|authentic|series|hockey|nhl|nhlpa|league|national|rookie|rookies|young|guns|card|cards|center|centre|defense|defence|defenseman|goalie|goaltender|wing|winger|left|right|forward|team|club|the|and|of|canadiens|maple|leafs|bruins|rangers|islanders|devils|flyers|penguins|capitals|hurricanes|panthers|lightning|sabres|senators|red|wings|blue|jackets|blackhawks|blues|predators|stars|wild|jets|avalanche|flames|oilers|canucks|kraken|sharks|kings|ducks|golden|knights|coyotes|whalers|nordiques|north|utah|montreal|toronto|boston|york|jersey|philadelphia|pittsburgh|washington|carolina|florida|tampa|bay|buffalo|ottawa|detroit|columbus|chicago|louis|nashville|dallas|minnesota|winnipeg|colorado|calgary|edmonton|vancouver|seattle|san|jose|los|angeles|anaheim|vegas|arizona|hartford|quebec|height|weight|born|shoots|catches|drafted|acquired|season|totals|games|goals|assists|points|printed|made|inc|ltd|company|trademark|rights|reserved|authentic|certified|gem|mint|psa|bgs|sgc|cgc|beckett)\b/i;
const title = s => s.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bMc([a-z])/g, (m, a) => 'Mc' + a.toUpperCase());

const flat = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
// True when a and b differ by at most one inserted, dropped or swapped-out letter.
const near = (a, b) => {
  if (a == b) return true; if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] == b[i]) i++;
  return a.length == b.length ? a.slice(i + 1) == b.slice(i + 1) : a.length > b.length ? a.slice(i + 1) == b.slice(i) : a.slice(i) == b.slice(i + 1);
};

// players: rows of [first, last, firstYear, lastYear (0 = recent), position].
// Returns a function that finds the best-supported player name in OCR lines.
export function playerFinder(players) {
  const byLast = new Map(), byLen = [];
  for (const p of players) { const k = flat(p[1]); if (!byLast.has(k)) { byLast.set(k, []); (byLen[k.length] ||= []).push(k) } byLast.get(k).push(p) }
  const active = (p, y) => !y || (y >= (p[2] || 2017) - 1 && (!p[3] || y <= p[3] + 2));
  return (lines, year) => {
    let best = null;
    lines.forEach((l, n) => {
      if (l.conf < 35) return;
      const tok = l.text.split(/[\s,]+/).map(flat).filter(Boolean), edge = d => (lines[n + d]?.text.split(/[\s,]+/).map(flat).filter(Boolean) || []);
      for (let i = 0; i < tok.length; i++) for (const span of [1, 2]) {
        const S = tok.slice(i, i + span).join(''); if (i + span > tok.length || S.length < 3) continue;
        const exact = byLast.get(S), keys = exact ? [S] : S.length >= 6 ? [-1, 0, 1].flatMap(d => byLen[S.length + d] || []).filter(k => near(k, S)) : [];
        const around = [tok[i - 1], tok[i + span], edge(-1).at(-1), edge(1)[0]].filter(Boolean);
        for (const k of keys) {
          const all = byLast.get(k), firsts = all.map(p => { const f = flat(p[0]); return around.includes(f) ? 3 : f.length >= 5 && around.some(a => near(a, f)) ? 2.2 : around.includes(f[0]) ? .8 : 0 });
          all.forEach((p, j) => {
            let s = (exact ? 2 : 1.2) + firsts[j]; const full = firsts[j] >= 2;
            // A surname alone is only trusted when it is clearly read, and never
            // when another word sits beside it: that word is a first name we don't know.
            const raw = l.text.split(/[\s,]+/).filter(w => flat(w)), beside = raw.filter((w, x) => (x < i || x >= i + span) && flat(w).length >= 3 && !NOT_NAMES.test(w));
            if (!full && (!exact || S.length < 5 || l.conf < 55 || NOT_NAMES.test(raw[i]) || beside.length)) return;
            const fits = active(p, year), only = all.filter(o => active(o, year)); if (year && fits) s += .5;
            s = s * (.5 + l.conf / 200) + Math.sqrt(l.h || 10) / 20;
            const sure = full || (year && fits && only.length == 1) || all.length == 1;
            if (!best || s > best.s) best = { s, player: sure ? p : null, name: sure ? p[0] + ' ' + p[1] : p[1] };
          });
        }
      }
    });
    return best && best.s >= 1.6 ? best : null;
  };
}

// lines: [{text, conf (0-100), h (text height in px)}]. find is optional, from playerFinder.
export function readCard(lines, find) {
  const all = lines.map(l => l.text).join('\n'), out = { player: '', year: '', set: '', number: '', serial: '', rookie: false, grade: 'Raw', who: null };
  const season = all.match(/\b((?:19|20)\d{2})\s?[-–\/]\s?(\d{2})\b/);
  if (season && (+season[1] + 1) % 100 == +season[2]) out.year = season[1] + '-' + season[2];
  const hit = find?.(lines, out.year ? +out.year.slice(0, 4) : 0);
  if (hit) { out.player = hit.name; out.who = hit.player }
  let best = 0;
  if (!hit) for (const l of lines) {
    const t = l.text.replace(/[^A-Za-zÀ-ÿ'\-. ]/g, ' ').replace(/\s+/g, ' ').trim(), w = t.split(' ');
    if (l.conf < 75 || w.length < 2 || w.length > 3 || w.some(x => x.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 2) || /\d/.test(l.text) || NOT_NAMES.test(t)) continue;
    const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, ''); if (letters.length < 6 || !w.every(x => /^[A-ZÀ-Ý]/.test(x))) continue;
    const s = l.conf / 100 * Math.sqrt(l.h || 10); if (s > best) { best = s; out.player = title(t) }
  }
  for (const s of SETS) if (CASED.has(s) ? new RegExp('\\b(' + s + '|' + s.toUpperCase() + ')\\b').test(all) && !/Maple Leaf|MAPLE LEAF/.test(all) : new RegExp('\\b' + s.replace(/[-\s]/g, '[-\\s]?') + '\\b', 'i').test(all)) { out.set = s; break }
  if (/\byoung\s+guns\b/i.test(all)) out.set = (out.set ? out.set + ' ' : '') + 'Young Guns';
  const no = all.match(/(?:\bNo\.?\s?|#\s?)([A-Z]{0,3}-?\d{1,4}[A-Z]?)\b/); if (no) out.number = no[1];
  const ser = all.match(/\b\d{1,4}\s?\/\s?(\d{2,4})\b/); if (ser && !season?.[0].includes(ser[0])) out.serial = '/' + ser[1];
  out.rookie = /\b(RC|ROOKIE( CARD)?|YOUNG GUNS)\b/.test(all.toUpperCase());
  const g = all.match(/\b(PSA|BGS|BVG|BCCG|SGC|CGC)\s{0,2}(10|[1-9](?:\.5)?)\b/), slab = all.match(/\b(PSA|BGS|BVG|BCCG|SGC|CGC)\b/), alone = lines.map(l => l.text.trim()).find(t => /^(10|[1-9](\.5)?)$/.test(t));
  if (g) out.grade = g[1] + ' ' + g[2]; else if (slab && alone) out.grade = slab[1] + ' ' + alone; // slab labels print the grade away from the grader's name
  return out;
}
export const cardName = c => [c.year, c.set, c.number && '#' + c.number, c.player, c.rookie && 'RC', c.serial].filter(Boolean).join(' ');

// sets: [[season, set, [[number, player], ...]], ...] from data/cards.json.
// Returns a search over the checklist: text in, best-matching cards out.
// A card is a candidate only if a word of the text is the player's last name.
export function cardFinder(sets) {
  const byLast = new Map();
  for (const [season, set, cards] of sets) for (const [num, player] of cards) {
    const names = player.split(' ').map(flat).filter(Boolean), k = names.at(-1); if (!k) continue;
    if (!byLast.has(k)) byLast.set(k, []); byLast.get(k).push({ season, set, num, player, names, setWords: set.split(/\s+/).map(flat).filter(w => w.length > 1) });
  }
  return (text, max = 8) => {
    const words = new Set(text.split(/[\s,]+/).map(flat).filter(Boolean)), pairs = text.split(/[\s,]+/).map(flat).filter(Boolean);
    for (let i = 0; i < pairs.length - 1; i++) words.add(pairs[i] + pairs[i + 1]);
    const season = text.match(/\b((?:19|20)\d{2})\s?[-–\/]\s?(\d{2})\b/), year = season ? season[1] + '-' + season[2] : (text.match(/\b(?:19|20)\d{2}\b/) || [''])[0];
    const num = (text.match(/#\s?([A-Za-z]{0,4}-?\d+[A-Za-z]{0,3})/) || [])[1]?.toUpperCase().replace(/^0+(?=\d)/, '');
    const alpha = pairs.filter(w => w.length > 1 && !/^(RC|YOUNG|GUNS|ROOKIE|HOCKEY|PSA|BGS|SGC|CGC)$/.test(w)), out = [];
    for (const w of words) for (const c of byLast.get(w) || []) {
      const first = c.names.length > 1 && c.names.slice(0, -1).every(n => words.has(n)), sameYear = year && (c.season == year || c.season.startsWith(year)), sameNum = num && c.num.toUpperCase() == num;
      if (year && !sameYear && season) continue;
      // A different first name beside the surname means a different player.
      if (!first && c.names.length > 1 && alpha.some(a => a != w && !w.includes(a) && !c.setWords.includes(a))) continue;
      const setHits = c.setWords.filter(x => words.has(x)).length;
      out.push({ ...c, exact: !!(first && sameYear && sameNum), score: 2 + (first ? 3 : 0) + (sameYear ? 3 : 0) + (sameNum ? 4 : 0) + (num && !sameNum ? -1 : 0) + setHits / Math.max(1, c.setWords.length) * 3 });
    }
    const top = out.sort((a, b) => b.score - a.score || b.season.localeCompare(a.season)).filter((c, i, a) => a.findIndex(o => o.season == c.season && o.set == c.set && o.num == c.num && o.player == c.player) == i);
    const lone = top[0]?.exact && (!top[1] || top[1].score < top[0].score);
    return top.filter(c => c.score >= (top[0]?.score >= 5 ? 5 : 2)).slice(0, max).map((c, i) => ({ name: `${c.season} ${c.set}${c.num ? ' #' + c.num : ''} ${c.player}`, exact: lone && i == 0, score: c.score }));
  };
}
