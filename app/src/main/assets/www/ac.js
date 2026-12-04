// My Remote — enjin aircond: kesan protokol, jana isyarat mengikut keadaan, dan peta butang suhu
(function (root) {
  'use strict';

  // Nyahkod pulse-distance kepada bingkai bit (dipisah oleh jurang > 3 ms)
  function frames(raw) {
    const fr = []; let cur = '';
    for (let i = 2; i < raw.length; i += 2) {
      const sp = i + 1 < raw.length ? raw[i + 1] : 0;
      if (sp > 3000 || i + 1 >= raw.length) { if (cur) fr.push(cur); cur = ''; }
      else cur += sp > 1000 ? '1' : '0';
    }
    return fr;
  }
  const toBytes = bits => { const o = []; for (let j = 0; j + 8 <= bits.length; j += 8) o.push(parseInt(bits.slice(j, j + 8).split('').reverse().join(''), 2)); return o; };
  const xor = a => a.reduce((x, y) => x ^ y, 0);

  // ---------- Kelon168 (Hisense, Kelon, sesetengah LG) ----------
  const KELON = {
    id: 'kelon168', name: 'Hisense / Kelon',
    min: 16, max: 30,
    modes: [['cool', 2, 'Sejuk', '❄️'], ['dry', 3, 'Kering', '💧'], ['fan', 4, 'Kipas', '🌀'], ['auto', 1, 'Auto', '♻️'], ['heat', 0, 'Panas', '☀️']],
    fans: [['auto', 0, 'Auto'], ['low', 3, 'Rendah'], ['med', 2, 'Sederhana'], ['high', 1, 'Tinggi']],
    // cmd: 1 kuasa, 2 suhu, 6 mod, 0x11 kipas, 7 ayun, 5 pemasa, 0 batal pemasa
    timerHours: [0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    bytes(st, cmd) {
      const mode = (KELON.modes.find(m => m[0] === st.mode) || KELON.modes[0])[1];
      const fan = (KELON.fans.find(f => f[0] === st.fan) || KELON.fans[0])[1];
      const flag = (cmd === 2 || cmd === 0x11 || cmd === 5) ? 1 : 0; // ikut corak remote asal
      const h = cmd === 5 ? (st.timer || 0) : 0;
      const tb = cmd === 5 ? ((Math.floor(h) & 0x3F) << 1) | (h % 1 ? 1 : 0) : 0;
      const t = Math.max(KELON.min, Math.min(KELON.max, st.temp)) - 16;
      const f1 = [0x83, 0x06, fan | ((cmd === 1 ? 1 : 0) << 2) | ((cmd === 7 ? 1 : 0) << 7), mode | (flag << 3) | (t << 4), tb, 0];
      const f2 = [0x80, 0, 0, 0, 0, 0, 0]; f2.push(xor(f1.slice(2)) ^ xor(f2));
      const f3 = [0, cmd, 0, 0, 0x08, 0]; f3.push(xor(f3));
      return [f1, f2, f3];
    },
    encode(st, cmd) {
      const p = [9000, 4500];
      const fr = KELON.bytes(st, cmd);
      fr.forEach((f, k) => {
        for (const b of f) for (let i = 0; i < 8; i++) p.push(560, (b >> i) & 1 ? 1690 : 560);
        p.push(560); if (k < 2) p.push(8000);
      });
      return p;
    },
    detect(raw) {
      const fr = frames(raw);
      if (fr.length !== 3 || fr[0].length !== 48 || fr[1].length !== 64) return null;
      const b = toBytes(fr[0]);
      if (b[0] !== 0x83 || b[1] !== 0x06) return null;
      const mode = (KELON.modes.find(m => m[1] === (b[3] & 7)) || KELON.modes[0])[0];
      const fan = (KELON.fans.find(f => f[1] === (b[2] & 3)) || KELON.fans[0])[0];
      return { temp: (b[3] >> 4) + 16, mode, fan };
    },
  };
  const PROTOS = [KELON];

  function detectProtocol(buttons) {
    for (const P of PROTOS) {
      for (const b of buttons) {
        const s = b.s; if (!s || typeof s[1] !== 'number') continue;
        const st = P.detect(s[2]); if (st) return { P, st };
      }
    }
    return null;
  }

  // ---------- Peta butang bernama suhu (cth. "24c", "Cool_24", "Heat 30") ----------
  const MODEW = [['cool', /cool|cold|sejuk|cooling/], ['heat', /heat|hot|warm/], ['dry', /dry|dehum/], ['fan', /\bfan\b|fan only|vent/], ['auto', /auto|smart|feel/]];
  function parseTempName(n) {
    const s = String(n).toLowerCase().replace(/_/g, ' ');
    if (/sleep|timer|hour|\dh\b|min/.test(s)) return null;
    const m = s.match(/(?:^|[^0-9])(1[6-9]|2[0-9]|3[0-2])(?![0-9])\s*(°\s*c|c\b|deg|°)?/);
    if (!m) return null;
    let mode = null; for (const [k, rx] of MODEW) if (rx.test(s)) { mode = k; break; }
    const pureNum = /^\s*(1[6-9]|2[0-9]|3[0-2])\s*(°\s*c|c|deg|°)?\s*$/.test(s);
    if (!m[2] && !mode && !pureNum) return null;
    let fan = null; if (/\b(hi|high|max)\b/.test(s)) fan = 'high'; else if (/\b(lo|low|min)\b/.test(s)) fan = 'low'; else if (/\bmed|mid\b/.test(s)) fan = 'med';
    return { temp: +m[1], mode: mode || 'any', fan };
  }
  function tempMap(buttons) {
    const map = {}; let n = 0;
    buttons.forEach((b, i) => {
      const p = parseTempName(b.n); if (!p) return;
      (map[p.mode] = map[p.mode] || {});
      if (map[p.mode][p.temp] == null || p.fan == null) map[p.mode][p.temp] = i;
      n++;
    });
    if (n < 3) return null;
    return map; // { mod: { suhu: indeksButang } }
  }

  const api = { frames, toBytes, KELON, detectProtocol, tempMap, parseTempName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ACEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
