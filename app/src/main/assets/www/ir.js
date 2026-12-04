// MyRemote — pengekod protokol IR (semantik alamat/arahan ikut format Flipper .ir)
// Output: { freq: Hz, pattern: [mark, space, mark, ...] dalam mikrosaat }
(function (root) {
  'use strict';

  function pushBitsLSB(arr, value, nbits, mark, one, zero) {
    for (let i = 0; i < nbits; i++) { arr.push(mark, ((value >>> i) & 1) ? one : zero); }
  }
  function pushBitsMSB(arr, value, nbits, mark, one, zero) {
    for (let i = nbits - 1; i >= 0; i--) { arr.push(mark, ((value >>> i) & 1) ? one : zero); }
  }
  // Gabungkan mark/space berturutan yang sama jenis (untuk Manchester)
  function levelsToPattern(levels, unit) {
    // levels: senarai 1 (mark) / 0 (space) setiap 'unit' us
    const out = []; let cur = null, len = 0;
    for (const l of levels) {
      if (l === cur) len += unit; else { if (cur !== null) out.push(len); cur = l; len = unit; }
    }
    if (cur === 1) out.push(len);
    // mesti bermula dengan mark
    if (levels[0] === 0) out.shift();
    return out;
  }
  function withGap(frame, totalPeriod) {
    const dur = frame.reduce((a, b) => a + b, 0);
    return frame.concat([Math.max(totalPeriod - dur, 10000)]);
  }
  function repeatFrames(frame, n, period) {
    let out = [];
    for (let i = 0; i < n; i++) {
      if (i < n - 1) out = out.concat(withGap(frame, period)); else out = out.concat(frame);
    }
    return out;
  }

  function nec(bytes, opts) {
    const o = Object.assign({ freq: 38000, hm: 9000, hs: 4500, m: 560, one: 1690, zero: 560 }, opts || {});
    const p = [o.hm, o.hs];
    for (const b of bytes) pushBitsLSB(p, b.v, b.n, o.m, o.one, o.zero);
    p.push(o.m);
    return p;
  }

  const enc = {
    NEC(a, c) {
      a &= 0xFF; c &= 0xFF;
      return { freq: 38000, pattern: nec([{ v: a, n: 8 }, { v: (~a) & 0xFF, n: 8 }, { v: c, n: 8 }, { v: (~c) & 0xFF, n: 8 }]) };
    },
    NECext(a, c) {
      return { freq: 38000, pattern: nec([{ v: a & 0xFFFF, n: 16 }, { v: c & 0xFFFF, n: 16 }]) };
    },
    NEC42(a, c) {
      a &= 0x1FFF; c &= 0xFF;
      return { freq: 38000, pattern: nec([{ v: a, n: 13 }, { v: (~a) & 0x1FFF, n: 13 }, { v: c, n: 8 }, { v: (~c) & 0xFF, n: 8 }]) };
    },
    NEC42ext(a, c) {
      return { freq: 38000, pattern: nec([{ v: a & 0x3FFFFFF, n: 26 }, { v: c & 0xFFFF, n: 16 }]) };
    },
    Samsung32(a, c) {
      a &= 0xFF; c &= 0xFF;
      return { freq: 38000, pattern: nec([{ v: a, n: 8 }, { v: a, n: 8 }, { v: c, n: 8 }, { v: (~c) & 0xFF, n: 8 }], { hm: 4500, hs: 4500, m: 550, one: 1650, zero: 550 }) };
    },
    Pioneer(a, c) {
      a &= 0xFF; c &= 0xFF;
      const f = nec([{ v: a, n: 8 }, { v: (~a) & 0xFF, n: 8 }, { v: c, n: 8 }, { v: (~c) & 0xFF, n: 8 }], { hm: 8500, hs: 4225, m: 500, one: 1500, zero: 500 });
      return { freq: 40000, pattern: repeatFrames(f, 2, 108000) };
    },
    RCA(a, c) {
      a &= 0xF; c &= 0xFF;
      const p = [4000, 4000];
      pushBitsMSB(p, a, 4, 500, 2000, 1000);
      pushBitsMSB(p, c, 8, 500, 2000, 1000);
      pushBitsMSB(p, (~a) & 0xF, 4, 500, 2000, 1000);
      pushBitsMSB(p, (~c) & 0xFF, 8, 500, 2000, 1000);
      p.push(500);
      return { freq: 56000, pattern: repeatFrames(p, 2, 64000) };
    },
    _sirc(a, c, abits) {
      const p = [2400, 600];
      for (let i = 0; i < 7; i++) p.push(((c >>> i) & 1) ? 1200 : 600, 600);
      for (let i = 0; i < abits; i++) p.push(((a >>> i) & 1) ? 1200 : 600, 600);
      p.pop(); // buang space terakhir
      return { freq: 40000, pattern: repeatFrames(p, 3, 45000) };
    },
    SIRC(a, c) { return enc._sirc(a & 0x1F, c & 0x7F, 5); },
    SIRC15(a, c) { return enc._sirc(a & 0xFF, c & 0x7F, 8); },
    SIRC20(a, c) { return enc._sirc(a & 0x1FFF, c & 0x7F, 13); },
    _rc5(a, c, x, toggle) {
      const field = x ? 0 : 1;
      const bits = [1, field, toggle ? 1 : 0];
      for (let i = 4; i >= 0; i--) bits.push((a >>> i) & 1);
      for (let i = 5; i >= 0; i--) bits.push((c >>> i) & 1);
      const lv = [];
      for (const b of bits) { if (b) lv.push(0, 1); else lv.push(1, 0); }
      const p = levelsToPattern(lv, 889);
      return { freq: 36000, pattern: p };
    },
    RC5(a, c, t) { return enc._rc5(a & 0x1F, c & 0x3F, false, t); },
    RC5X(a, c, t) { return enc._rc5(a & 0x1F, c & 0x3F, true, t); },
    RC6(a, c, toggle) {
      const u = 444;
      const lv = [];
      for (let i = 0; i < 6; i++) lv.push(1); // leader 2666
      lv.push(0, 0); // 889
      lv.push(1, 0); // start bit "1"
      for (let i = 0; i < 3; i++) lv.push(0, 1); // mode 000 ("0" = space,mark)
      if (toggle) lv.push(1, 1, 0, 0); else lv.push(0, 0, 1, 1); // trailer (lebar 2x)
      const data = ((a & 0xFF) << 8) | (c & 0xFF);
      for (let i = 15; i >= 0; i--) { if ((data >>> i) & 1) lv.push(1, 0); else lv.push(0, 1); }
      return { freq: 36000, pattern: levelsToPattern(lv, u) };
    },
    Kaseikyo(a, c) {
      const vendor = (a >>> 8) & 0xFFFF;
      const genre1 = (a >>> 4) & 0xF, genre2 = a & 0xF, id = (a >>> 24) & 0x3;
      c &= 0x3FF;
      const vp = ((vendor >> 12) ^ (vendor >> 8) ^ (vendor >> 4) ^ vendor) & 0xF;
      const b = [vendor & 0xFF, (vendor >> 8) & 0xFF, vp | (genre1 << 4), genre2 | ((c & 0xF) << 4), ((c >> 4) & 0x3F) | (id << 6)];
      b.push(b[2] ^ b[3] ^ b[4]);
      const p = [3456, 1728];
      for (const x of b) pushBitsLSB(p, x, 8, 432, 1296, 432);
      p.push(432);
      return { freq: 37000, pattern: p };
    },
  };

  // b: [nama, protokol, alamat, arahan] atau [nama, frekuensi, [data...]]
  let toggleBit = 0;
  function encodeButton(b) {
    if (typeof b[1] === 'number') {
      let d = b[2].slice();
      if (d.length % 2 === 0) d.pop(); // mesti berakhir dengan mark
      return { freq: b[1], pattern: d };
    }
    const f = enc[b[1]];
    if (!f) throw new Error('Protokol tidak disokong: ' + b[1]);
    toggleBit ^= 1;
    return f(b[2] >>> 0, b[3] >>> 0, toggleBit);
  }
  function protocols() { return Object.keys(enc).filter(k => k[0] !== '_'); }
  function bitsFor(proto) {
    return { NEC: 8, NECext: 16, NEC42: 8, NEC42ext: 16, Samsung32: 8, Pioneer: 8, RCA: 8, SIRC: 7, SIRC15: 7, SIRC20: 7, RC5: 6, RC5X: 6, RC6: 8, Kaseikyo: 10 }[proto] || 8;
  }

  const api = { encodeButton, protocols, bitsFor, enc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.IRCodec = api;
})(typeof window !== 'undefined' ? window : globalThis);
