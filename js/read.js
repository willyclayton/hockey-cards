// Turns OCR output for one card into a best-guess card name.
// Only reports what is printed: nothing here fills in a set, number or year
// that the OCR didn't see. Every result is a guess the user confirms.

const SETS = ['Upper Deck', 'O-Pee-Chee', 'Topps', 'Parkhurst', 'Pro Set', 'Fleer', 'Donruss', 'Bowman', 'Pinnacle', 'Panini', 'SP Authentic', 'SPx', 'SkyBox', 'Black Diamond', 'Artifacts', 'Synergy', 'Trilogy', 'Tim Hortons', 'Metal Universe', 'Stadium Club'];
const NOT_NAMES = /\b(upper|deck|chee|topps|parkhurst|fleer|donruss|bowman|pinnacle|panini|skybox|authentic|series|hockey|nhl|nhlpa|league|national|rookie|rookies|young|guns|card|cards|center|centre|defense|defence|defenseman|goalie|goaltender|wing|winger|left|right|forward|team|club|the|and|of|canadiens|maple|leafs|bruins|rangers|islanders|devils|flyers|penguins|capitals|hurricanes|panthers|lightning|sabres|senators|red|wings|blue|jackets|blackhawks|blues|predators|stars|wild|jets|avalanche|flames|oilers|canucks|kraken|sharks|kings|ducks|golden|knights|coyotes|whalers|nordiques|north|utah|montreal|toronto|boston|york|jersey|philadelphia|pittsburgh|washington|carolina|florida|tampa|bay|buffalo|ottawa|detroit|columbus|chicago|louis|nashville|dallas|minnesota|winnipeg|colorado|calgary|edmonton|vancouver|seattle|san|jose|los|angeles|anaheim|vegas|arizona|hartford|quebec|height|weight|born|shoots|catches|drafted|acquired|season|totals|games|goals|assists|points|printed|made|inc|ltd|company|trademark|rights|reserved|authentic|certified|gem|mint|psa|bgs|sgc|cgc|beckett)\b/i;
const title = s => s.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bMc([a-z])/g, (m, a) => 'Mc' + a.toUpperCase());

// lines: [{text, conf (0-100), h (text height in px)}]
export function readCard(lines) {
  const all = lines.map(l => l.text).join('\n'), out = { player: '', year: '', set: '', number: '', serial: '', rookie: false, grade: 'Raw' };
  let best = 0;
  for (const l of lines) {
    const t = l.text.replace(/[^A-Za-zÀ-ÿ'\-. ]/g, ' ').replace(/\s+/g, ' ').trim(), w = t.split(' ');
    if (l.conf < 60 || w.length < 2 || w.length > 3 || w.some(x => x.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 2) || /\d/.test(l.text) || NOT_NAMES.test(t)) continue;
    const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, ''); if (letters.length < 6 || !w.every(x => /^[A-ZÀ-Ý]/.test(x))) continue;
    const s = l.conf / 100 * Math.sqrt(l.h || 10); if (s > best) { best = s; out.player = title(t) }
  }
  const season = all.match(/\b((?:19|20)\d{2})\s?[-–\/]\s?(\d{2})\b/);
  if (season && (+season[1] + 1) % 100 == +season[2]) out.year = season[1] + '-' + season[2];
  for (const s of SETS) if (new RegExp('\\b' + s.replace(/[-\s]/g, '[-\\s]?') + '\\b', 'i').test(all)) { out.set = s; break }
  if (/\byoung\s+guns\b/i.test(all)) out.set = (out.set ? out.set + ' ' : '') + 'Young Guns';
  const no = all.match(/(?:\bNo\.?\s?|#\s?)([A-Z]{0,3}-?\d{1,4})\b/); if (no) out.number = no[1];
  const ser = all.match(/\b\d{1,4}\s?\/\s?(\d{2,4})\b/); if (ser && !season?.[0].includes(ser[0])) out.serial = '/' + ser[1];
  out.rookie = /\b(RC|ROOKIE( CARD)?|YOUNG GUNS)\b/.test(all.toUpperCase());
  const g = all.match(/\b(PSA|BGS|SGC|CGC)\s{0,2}(10|[1-9](?:\.5)?)\b/); if (g) out.grade = g[1] + ' ' + g[2];
  return out;
}
export const cardName = c => [c.year, c.set, c.number && '#' + c.number, c.player, c.rookie && 'RC', c.serial].filter(Boolean).join(' ');
