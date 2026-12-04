// Tukar Flipper-IRDB (CC0) kepada pangkalan data JSON untuk app MyRemote.
// Guna: node tools/build-db.mjs <laluan/Flipper-IRDB> <laluan/output/db>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SRC = process.argv[2];
const OUT = process.argv[3];
if (!SRC || !OUT) { console.error('Guna: node build-db.mjs <Flipper-IRDB> <out/db>'); process.exit(1); }

// Kategori: [folder, label BM, ikon, kumpulan]
const CATS = [
  ['ACs', 'Penghawa dingin (aircond)', '❄️'],
  ['Fans', 'Kipas', '🌀'],
  ['TVs', 'TV', '📺'],
  ['Streaming_Devices', 'TV box / Streaming', '📦'],
  ['Cable_Boxes', 'Dekoder kabel / satelit', '📡'],
  ['DVB-T', 'Dekoder DVB-T (MYTV)', '📡'],
  ['TV_Tuner', 'Penala TV', '📡'],
  ['LED_Lighting', 'Lampu / LED', '💡'],
  ['Projectors', 'Projektor', '📽️'],
  ['SoundBars', 'Soundbar', '🔊'],
  ['Speakers', 'Speaker', '🔈'],
  ['Audio_and_Video_Receivers', 'Sistem audio / AV receiver', '🎛️'],
  ['Air_Purifiers', 'Penulen udara', '🌬️'],
  ['Humidifiers', 'Pelembap udara', '💧'],
  ['Heaters', 'Pemanas', '🔥'],
  ['Fireplaces', 'Pendiang elektrik', '🔥'],
  ['Vacuum_Cleaners', 'Pembersih vakum / robot', '🧹'],
  ['Window_cleaners', 'Robot cuci tingkap', '🪟'],
  ['DVD_Players', 'Pemain DVD', '💿'],
  ['Blu-Ray', 'Pemain Blu-ray', '💿'],
  ['CD_Players', 'Pemain CD', '💿'],
  ['Monitors', 'Monitor', '🖥️'],
  ['Touchscreen_Displays', 'Paparan skrin sentuh', '🖥️'],
  ['Digital_Signs', 'Papan tanda digital', '🪧'],
  ['Consoles', 'Konsol permainan', '🎮'],
  ['Computers', 'Komputer', '💻'],
  ['Multimedia', 'Pemain multimedia', '🎞️'],
  ['Car_Multimedia', 'Multimedia kereta', '🚗'],
  ['Head_Units', 'Head unit kereta', '🚗'],
  ['Cameras', 'Kamera', '📷'],
  ['CCTV', 'CCTV', '📹'],
  ['Videoconferencing', 'Persidangan video', '🎥'],
  ['Whiteboards', 'Papan putih interaktif', '📋'],
  ['KVM', 'Suis KVM', '🔀'],
  ['Converters', 'Penukar isyarat', '🔀'],
  ['Clocks', 'Jam', '⏰'],
  ['Picture_Frames', 'Bingkai foto digital', '🖼️'],
  ['Toys', 'Mainan', '🧸'],
  ['Bidet', 'Bidet', '🚽'],
  ['Dust_Collectors', 'Pengumpul habuk', '🧹'],
  ['Handicap_Ceiling_Lifts', 'Lif siling OKU', '♿'],
  ['VCR', 'VCR', '📼'],
  ['Laserdisc', 'Laserdisc', '💿'],
  ['MiniDisc', 'MiniDisc', '💿'],
  ['Universal_TV_Remotes', 'Remote TV universal', '🎚️'],
  ['Miscellaneous', 'Lain-lain', '🔧'],
];

const PROTOS = new Set(['NEC', 'NECext', 'NEC42', 'NEC42ext', 'Samsung32', 'SIRC', 'SIRC15', 'SIRC20', 'RC5', 'RC5X', 'RC6', 'Kaseikyo', 'RCA', 'Pioneer']);

function hexLE(s) {
  const b = s.trim().split(/\s+/).map(x => parseInt(x, 16));
  return ((b[0] || 0) | ((b[1] || 0) << 8) | ((b[2] || 0) << 16) | ((b[3] || 0) << 24)) >>> 0;
}

function parseIr(text) {
  const out = [];
  let cur = null;
  const flush = () => { if (cur && cur.name) out.push(cur); cur = null; };
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) { if (line.startsWith('#')) flush(); continue; }
    const i = line.indexOf(':'); if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (k === 'name') { flush(); cur = { name: v }; }
    else if (cur) cur[k] = v;
  }
  flush();
  const btns = [];
  for (const s of out) {
    const name = s.name.replace(/\s+/g, ' ').slice(0, 40);
    const type = (s.type || '').trim();
    if (type === 'parsed') {
      const p = (s.protocol || '').trim();
      if (!PROTOS.has(p) || !s.address || !s.command) continue;
      btns.push([name, p, hexLE(s.address), hexLE(s.command)]);
    } else if (type === 'raw') {
      const f = parseInt(s.frequency || '38000', 10) || 38000;
      const d = (s.data || '').split(/\s+/).map(n => parseInt(n, 10)).filter(n => n > 0 && n < 200000);
      if (d.length < 6) continue;
      btns.push([name, f, d]);
    }
  }
  return btns;
}

function walk(dir) {
  const res = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) res.push(...walk(p));
    else if (e.name.toLowerCase().endsWith('.ir')) res.push(p);
  }
  return res;
}

const slug = s => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'x';
const prettyBrand = s => s.replace(/_/g, ' ').trim();
const sigKey = b => b.length === 4 ? `${b[1]}:${b[2]}:${b[3]}` : `R${b[1]}:${b[2].slice(0, 40).map(x => Math.round(x / 50)).join(',')}`;

const POWER_RX = /^(power|pwr|on[\s_-]?off|power[\s_-]?(toggle|on|off)?|standby|on|off|power_on|power_off|onoff|turn[\s_]?on|turn[\s_]?off)$/i;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const index = { version: 1, generated: new Date().toISOString().slice(0, 10), source: 'Flipper-IRDB (CC0)', categories: [] };
let totalSets = 0, totalBtns = 0;

for (const [folder, label, icon] of CATS) {
  const cdir = path.join(SRC, folder);
  if (!fs.existsSync(cdir)) continue;
  const cid = slug(folder);
  fs.mkdirSync(path.join(OUT, cid), { recursive: true });
  const brands = new Map();
  // fail .ir terus di bawah kategori => jenama "Generik"
  for (const file of walk(cdir)) {
    const rel = path.relative(cdir, file).split(path.sep);
    let brand = rel.length > 1 ? rel[0] : 'Generik';
    brand = prettyBrand(brand);
    const btns = parseIr(fs.readFileSync(file, 'utf8'));
    if (!btns.length) continue;
    let model = rel.slice(rel.length > 1 ? 1 : 0).join(' / ').replace(/\.ir$/i, '').replace(/_/g, ' ');
    const bl = brand.toLowerCase();
    if (model.toLowerCase().startsWith(bl + ' ')) model = model.slice(bl.length + 1);
    if (!brands.has(brand)) brands.set(brand, []);
    brands.get(brand).push({ model: model || brand, btns });
  }
  const catEntry = { id: cid, folder, label, icon, brands: [] };
  const powerSeen = new Map(); // isyarat kuasa unik untuk imbas pantas seluruh kategori
  const sortedBrands = [...brands.keys()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  for (const brand of sortedBrands) {
    const raw = brands.get(brand);
    // buang set pendua
    const seen = new Set(); const sets = [];
    for (const s of raw) {
      const key = s.btns.map(b => b[0].toLowerCase() + '=' + sigKey(b)).sort().join('|');
      const h = crypto.createHash('sha1').update(key).digest('hex').slice(0, 10);
      if (seen.has(h)) continue; seen.add(h);
      // buang butang pendua (nama + isyarat sama)
      const bseen = new Set(); const btns = [];
      for (const b of s.btns) { const k = b[0] + '|' + sigKey(b); if (!bseen.has(k)) { bseen.add(k); btns.push(b); } }
      sets.push({ id: h, model: s.model, b: btns });
    }
    // susun: set yang ada butang kuasa & lebih banyak butang dahulu
    const hasPower = s => s.b.some(b => POWER_RX.test(b[0].trim()));
    sets.sort((x, y) => (hasPower(y) - hasPower(x)) || (y.b.length - x.b.length) || x.model.localeCompare(y.model));
    const bid = slug(brand);
    fs.writeFileSync(path.join(OUT, cid, bid + '.json'), JSON.stringify({ brand, category: cid, sets }));
    catEntry.brands.push({ id: bid, name: brand, sets: sets.length });
    totalSets += sets.length; totalBtns += sets.reduce((n, s) => n + s.b.length, 0);
    for (const s of sets) {
      const pb = s.b.find(b => POWER_RX.test(b[0].trim()));
      if (!pb) continue;
      const k = sigKey(pb);
      if (!powerSeen.has(k)) powerSeen.set(k, { brand, bid, set: s.id, model: s.model, b: pb });
    }
  }
  fs.writeFileSync(path.join(OUT, cid, '_power.json'), JSON.stringify([...powerSeen.values()]));
  catEntry.powerCount = powerSeen.size;
  index.categories.push(catEntry);
}

fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
console.log(`Kategori: ${index.categories.length}, set: ${totalSets}, butang: ${totalBtns}`);
