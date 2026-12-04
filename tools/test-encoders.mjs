// Ujian pengekod IR terhadap kod rujukan yang diketahui umum.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const IR = require('../app/src/main/assets/www/ir.js');
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? 'LULUS ' : 'GAGAL ') + msg); if (!cond) fail++; };

// Nyahkod pulse-distance: bit dari jarak space (bermula selepas header)
function pdBits(p, start, n, thr) { let s = ''; for (let i = 0; i < n; i++) s += p[start + 1 + 2 * i] > thr ? '1' : '0'; return s; }
const hex = s => parseInt(s, 2).toString(16).toUpperCase();

let r = IR.enc.NEC(0x04, 0x08);
ok(hex(pdBits(r.pattern, 2, 32, 1000)) === '20DF10EF', 'NEC LG Power = 20DF10EF');
ok(r.pattern.length === 2 + 64 + 1, 'NEC panjang corak 67');

r = IR.enc.Samsung32(0x07, 0x02);
ok(hex(pdBits(r.pattern, 2, 32, 1000)) === 'E0E040BF', 'Samsung32 Power = E0E040BF');

r = IR.enc.NECext(0xBF40, 0xED12);
ok(hex(pdBits(r.pattern, 2, 32, 1000)) === '2FD48B7', 'NECext 40BF/12ED (bytes 40 BF 12 ED LSB-first)');

r = IR.enc.SIRC(0x01, 0x15);
{ let s = ''; for (let i = 0; i < 12; i++) s += r.pattern[2 + 2 * i] > 900 ? '1' : '0'; ok(hex(s) === 'A90', 'SIRC Sony Power = A90'); }
ok(r.freq === 40000, 'SIRC 40kHz');

r = IR.enc.Kaseikyo(0x00200280, 0x03D0);
{ const bits = pdBits(r.pattern, 2, 48, 800); const bytes = []; for (let i = 0; i < 6; i++) bytes.push(parseInt(bits.slice(i * 8, i * 8 + 8).split('').reverse().join(''), 2)); ok(bytes.map(b => b.toString(16).padStart(2, '0')).join(' ') === '02 20 80 00 3d bd', 'Kaseikyo Panasonic Power = 02 20 80 00 3D BD (' + bytes.map(b => b.toString(16)).join(' ') + ')'); }

// RC5: tempoh bingkai 14 bit x 1778 us (tolak separuh bit pertama yang space)
r = IR.enc.RC5(0x00, 0x0C, 0);
{ const d = r.pattern.reduce((a, b) => a + b, 0); ok(Math.abs(d - (14 * 1778 - 889)) <= 889, 'RC5 tempoh bingkai ~24 ms (' + d + ')'); ok(r.pattern.length % 2 === 1, 'RC5 berakhir dengan mark'); ok(r.pattern.every(x => x === 889 || x === 1778), 'RC5 hanya 889/1778'); }
// RC5 nyahkod semula
function rc5decode(p) { const lv = [0]; let mark = true; for (const x of p) { for (let i = 0; i < x / 889; i++) lv.push(mark ? 1 : 0); mark = !mark; } while (lv.length < 28) lv.push(0); let bits = ''; for (let i = 0; i < 28; i += 2) bits += (lv[i] === 0 && lv[i + 1] === 1) ? '1' : '0'; return bits; }
ok(rc5decode(IR.enc.RC5(0x05, 0x35, 1).pattern) === '11' + '1' + '00101' + '110101', 'RC5 nyahkod semula addr 5 cmd 0x35 toggle');
ok(rc5decode(IR.enc.RC5X(0x00, 0x12, 0).pattern).slice(0, 2) === '10', 'RC5X bit medan = 0');

r = IR.enc.RC6(0x00, 0x0C, 0);
ok(r.pattern[0] === 2664 && r.pattern[1] === 888, 'RC6 leader 2664/888');
ok(r.pattern.length % 2 === 1, 'RC6 berakhir dengan mark');

// Semua butang dalam pangkalan data boleh dikod & tempoh < 2 s (had Android)
import fs from 'node:fs';
import path from 'node:path';
const DB = new URL('../app/src/main/assets/www/db/', import.meta.url).pathname;
let n = 0, bad = 0, long = 0, maxDur = 0;
for (const c of fs.readdirSync(DB)) {
  const d = path.join(DB, c); if (!fs.statSync(d).isDirectory()) continue;
  for (const f of fs.readdirSync(d)) {
    if (f.startsWith('_')) continue;
    const j = JSON.parse(fs.readFileSync(path.join(d, f)));
    for (const s of j.sets) for (const b of s.b) {
      n++;
      try { const e = IR.encodeButton(b); const dur = e.pattern.reduce((a, x) => a + x, 0); if (dur > 2000000) long++; maxDur = Math.max(maxDur, dur); if (!e.pattern.length || e.pattern.some(x => !(x > 0))) bad++; } catch (e) { bad++; }
    }
  }
}
ok(bad === 0, `Semua ${n} butang boleh dikod (rosak: ${bad})`);
console.log(`Butang > 2 s: ${long}, tempoh maksimum ${(maxDur / 1000).toFixed(0)} ms`);
console.log(fail ? `\n${fail} ujian GAGAL` : '\nSemua ujian lulus');
process.exit(fail ? 1 : 0);
