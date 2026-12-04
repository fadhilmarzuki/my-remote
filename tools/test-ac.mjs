// Ujian enjin aircond: isyarat yang dijana mesti sama bit-demi-bit dengan rakaman asal remote Hisense
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const AC = require('../app/src/main/assets/www/ac.js');
const db = JSON.parse(fs.readFileSync(new URL('../app/src/main/assets/www/db/acs/hisense.json', import.meta.url)));
const set = db.sets.find(s => s.model === 'DG11J1-99 celsius');
const B = Object.fromEntries(set.b.map(b => [b[0], b]));
let fail = 0;
const cls = x => x > 3000 ? 'G' : x > 1000 ? 'L' : 'S';
function same(name, pat) {
  const raw = B[name.split(' (')[0]][2];
  const a = raw.map(cls).join(''), b = pat.map(cls).join('');
  const ok = a === b;
  console.log((ok ? 'LULUS ' : 'GAGAL ') + name + (ok ? '' : `\n  asal ${a}\n  jana ${b}`));
  if (!ok) fail++;
}
for (let t = 16; t <= 30; t++) same(t + 'c', AC.KELON.encode({ temp: t, mode: 'cool', fan: 'auto' }, 2));
same('Mode Cold', AC.KELON.encode({ temp: 24, mode: 'cool', fan: 'auto' }, 6));
same('Mode Dry', AC.KELON.encode({ temp: 23, mode: 'dry', fan: 'auto' }, 6));
same('FAN Low', AC.KELON.encode({ temp: 30, mode: 'cool', fan: 'low' }, 0x11));
same('FAN Max', AC.KELON.encode({ temp: 30, mode: 'cool', fan: 'high' }, 0x11));
same('Power', AC.KELON.encode({ temp: 16, mode: 'cool', fan: 'auto' }, 1));
for (const [n, t, h] of [['Sleep 1h', 16, 1], ['Sleep 2h', 19, 2], ['Sleep 3h', 20, 3], ['Sleep 4h', 20, 4], ['Sleep 5h', 21, 5], ['Sleep 10h', 22, 10]])
  same(n + ' (pemasa ' + h + ' j)', AC.KELON.encode({ temp: t, mode: 'cool', fan: 'auto', timer: h }, 5));
same('Sleep off (batal pemasa)', AC.KELON.encode({ temp: 16, mode: 'cool', fan: 'auto' }, 0));
const d = AC.detectProtocol(set.b.map(b => ({ n: b[0], s: b })));
console.log(d && d.P.id === 'kelon168' ? 'LULUS kesan protokol Kelon168' : 'GAGAL kesan protokol'); if (!d) fail++;
const tm = AC.tempMap(set.b.map(b => ({ n: b[0], s: b })));
console.log(tm && Object.keys(tm.any || {}).length === 15 ? 'LULUS peta suhu 16–30' : 'GAGAL peta suhu ' + JSON.stringify(tm)); 
for (const n of ['Sleep 10h', 'Sleep 20h', '61f', 'Timer 20']) if (AC.parseTempName(n)) { console.log('GAGAL bukan suhu: ' + n); fail++; }
for (const [n, t] of [['Cool_24', 24], ['Heat 30C', 30], ['26c', 26], ['cool_hi_22', 22]]) { const p = AC.parseTempName(n); if (!p || p.temp !== t) { console.log('GAGAL suhu: ' + n); fail++; } }
console.log(fail ? fail + ' GAGAL' : 'Semua ujian aircond lulus');
process.exit(fail ? 1 : 0);
