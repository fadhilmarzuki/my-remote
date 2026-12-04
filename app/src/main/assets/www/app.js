/* My Remote — logik app (WebView + jambatan AndroidIR) */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const V = $('#view');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BR = window.AndroidIR || null;
  const KEY = 'myremote.v1';

  // ---------- Simpanan ----------
  let store = { remotes: [], settings: { repeat: 1, haptic: true, autoMs: 2500, hub: '', transport: 'auto' } };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.remotes) { const d = store.settings; store = Object.assign(store, s); store.settings = Object.assign(d, s.settings || {}); } } catch (e) { }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { toast('Gagal simpan: ' + e.message); } };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------- Utiliti ----------
  let tt;
  function toast(m, ms) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms || 1800); }
  function hasIR() { try { return !!(BR && BR.hasIrEmitter()); } catch (e) { return false; } }
  function vibrate() { if (!store.settings.haptic) return; try { BR ? BR.vibrate(25) : (navigator.vibrate && navigator.vibrate(25)); } catch (e) { } }

  // ---------- HTTP (Hub IR) ----------
  const pend = {}; let hseq = 0;
  window.__httpCb = (id, r) => { const f = pend[id]; delete pend[id]; if (f) f(r); };
  function http(method, url, body, timeout) {
    return new Promise(res => {
      if (BR && BR.http) { const id = 'h' + (++hseq); pend[id] = res; BR.http(id, method, url, body || '', timeout || 5000); return; }
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout || 5000);
      fetch(url, { method, body: body || undefined, signal: ctl.signal }).then(r => r.text()).then(b => res({ ok: true, body: b }))
        .catch(e => res({ ok: false, error: e.name === 'AbortError' ? 'Tamat masa' : e.message })).finally(() => clearTimeout(t));
    });
  }
  function findHub() {
    return new Promise(res => { if (BR && BR.findHub) { const id = 'f' + (++hseq); pend[id] = res; BR.findHub(id); } else res({ ok: false, error: 'Carian automatik hanya dalam app Android' }); });
  }
  const hubUrl = () => { let u = (store.settings.hub || '').trim(); if (!u) return ''; if (!/^https?:\/\//.test(u)) u = 'http://' + u; return u.replace(/\/+$/, ''); };
  function useHub() { const t = store.settings.transport || 'auto'; if (t === 'hub') return !!hubUrl(); if (t === 'phone') return false; return !hasIR() && !!hubUrl(); }
  async function hubJSON(path, method, body, timeout) {
    const u = hubUrl(); if (!u) return { ok: false, error: 'Hub IR belum ditetapkan' };
    const r = await http(method || 'GET', u + path, body, timeout);
    if (!r.ok) return { ok: false, error: 'Hub tidak dapat dihubungi: ' + r.error };
    try { return JSON.parse(r.body); } catch (e) { return { ok: false, error: 'Jawapan Hub tidak sah' }; }
  }
  // Rakam satu isyarat melalui Hub -> [nama, frekuensi, data]
  async function learn(name, ms) {
    const r = await hubJSON('/learn?timeout=' + (ms || 10000), 'GET', null, (ms || 10000) + 5000);
    if (!r.ok) return { error: r.error || 'Gagal' };
    return { sig: [name, r.freq || 38000, r.data], proto: r.protocol, value: r.value };
  }

  function send(sig, el) {
    let e;
    try { e = IRCodec.encodeButton(sig); } catch (err) { toast(err.message); return false; }
    vibrate();
    if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 180); }
    if (useHub()) {
      hubJSON('/send', 'POST', JSON.stringify({ freq: e.freq, data: e.pattern }), 4000).then(r => { if (!r.ok) toast(r.error || 'Hub gagal hantar', 3000); });
      return true;
    }
    if (BR && hasIR()) {
      const reps = Math.max(1, store.settings.repeat | 0);
      for (let i = 0; i < reps; i++) {
        const r = BR.transmit(e.freq, e.pattern.join(','));
        if (r !== 'ok') { toast(r, 3000); return false; }
      }
    } else if (BR) {
      toast('Telefon ini tiada pemancar IR. Tetapkan Hub IR di menu ⋮ → Hub IR.', 3500); return false;
    } else {
      const p = typeof sig[1] === 'number' ? 'RAW' : sig[1];
      toast(`Demo (tiada IR): ${p} · ${Math.round(e.freq / 1000)} kHz · ${e.pattern.length} denyut`);
    }
    return true;
  }
  function sigLabel(s) {
    if (typeof s[1] === 'number') return `RAW ${Math.round(s[1] / 1000)}kHz · ${s[2].length}`;
    return `${s[1]} A:0x${(s[2] >>> 0).toString(16).toUpperCase()} C:0x${(s[3] >>> 0).toString(16).toUpperCase()}`;
  }

  // ---------- Nama butang -> jenis piawai ----------
  const KEYMAP = [
    ['power', /^(power|pwr|power ?toggle|on ?\/? ?off|onoff|standby|power ?button|tv ?power|pow|power ?on ?\/? ?off|on ?off ?power)$/, '⏻', 'Kuasa'],
    ['on', /^(on|power ?on|turn ?on|pwr ?on|lamp ?on|light ?on)$/, '⏻', 'Hidup'],
    ['off', /^(off|power ?off|turn ?off|pwr ?off|lamp ?off|light ?off)$/, '⭘', 'Mati'],
    ['vol_up', /^(vol(ume)? ?(\+|up|plus|inc)|v ?\+|vol\+)$/, '🔊', 'Vol +'],
    ['vol_dn', /^(vol(ume)? ?(-|dn|down|minus|dec)|v ?-|vol-)$/, '🔉', 'Vol −'],
    ['mute', /^(mute|silence|vol ?mute)$/, '🔇', 'Senyap'],
    ['ch_up', /^(ch(annel)? ?(\+|up|plus|next)|p ?\+|prog ?(\+|up)|page ?up)$/, '⏶', 'Ch +'],
    ['ch_dn', /^(ch(annel)? ?(-|dn|down|minus|prev)|p ?-|prog ?(-|down)|page ?down)$/, '⏷', 'Ch −'],
    ['up', /^(up|arrow ?up|cursor ?up|nav ?up|dpad ?up)$/, '▲', ''],
    ['down', /^(down|dn|arrow ?down|cursor ?down|nav ?down|dpad ?down)$/, '▼', ''],
    ['left', /^(left|arrow ?left|cursor ?left|nav ?left|dpad ?left)$/, '◀', ''],
    ['right', /^(right|arrow ?right|cursor ?right|nav ?right|dpad ?right)$/, '▶', ''],
    ['ok', /^(ok|enter|select|confirm|center)$/, '', 'OK'],
    ['temp_up', /^(temp(erature)? ?(\+|up|plus)|t ?\+|warmer)$/, '🌡️', 'Suhu +'],
    ['temp_dn', /^(temp(erature)? ?(-|dn|down|minus)|t ?-|cooler)$/, '🌡️', 'Suhu −'],
    ['back', /^(back|return|exit|ret)$/, '↩', 'Kembali'],
    ['home', /^(home|smart ?hub)$/, '⌂', 'Utama'],
    ['menu', /^(menu|setup|settings)$/, '☰', 'Menu'],
    ['input', /^(input|source|src|av|tv ?\/ ?av|input ?select)$/, '⇄', 'Input'],
    ['mode', /^(mode)$/, '⚙️', 'Mod'],
    ['fan', /^(fan|speed|fan ?speed|wind)$/, '🌀', 'Kipas'],
    ['swing', /^(swing|osc|oscillat(e|ion)|rotate|sweep|louver)$/, '↔', 'Ayun'],
    ['timer', /^(timer)$/, '⏲', 'Pemasa'],
    ['sleep', /^(sleep|night)$/, '🌙', 'Tidur'],
    ['play', /^(play|play ?\/ ?pause|pause)$/, '⏯', ''],
    ['bright_up', /^(brighter|bright(ness)? ?(\+|up)|light ?\+|dim ?up|lighter)$/, '☀️', 'Cerah +'],
    ['bright_dn', /^(dimmer|darker|bright(ness)? ?(-|down|dn)|light ?-|dim ?(down|dn)?)$/, '🔅', 'Cerah −'],
  ];
  function canon(n) {
    const s = String(n).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    const m = s.match(/^(?:num(?:ber)?|key|digit|btn)? ?(\d)$/); if (m) return 'n' + m[1];
    for (const k of KEYMAP) if (k[1].test(s)) return k[0];
    return null;
  }
  const kmeta = c => KEYMAP.find(k => k[0] === c);
  const pretty = n => String(n).replace(/_/g, ' ');

  // ---------- Pangkalan data ----------
  let INDEX = null; const cache = {};
  async function getJSON(u) { if (cache[u]) return cache[u]; const r = await fetch(u); if (!r.ok) throw new Error('Gagal muat ' + u); return (cache[u] = await r.json()); }
  async function loadIndex() { if (!INDEX) INDEX = await getJSON('db/index.json'); return INDEX; }
  const catOf = id => INDEX && INDEX.categories.find(c => c.id === id);

  // ---------- Navigasi ----------
  const stack = [];
  function go(fn, ...args) { stopAuto(); stack.push([fn, args]); fn(...args); window.scrollTo(0, 0); syncBack(); }
  function replace(fn, ...args) { stopAuto(); stack.pop(); go(fn, ...args); }
  function rerender() { const [fn, args] = stack[stack.length - 1]; fn(...args); }
  function goBack() {
    if (closeSheet()) return true;
    if (document.getElementById('welcome')) return true;
    if (stack.length <= 1) return false;
    stopAuto(); stack.pop(); const [fn, args] = stack[stack.length - 1]; fn(...args); syncBack(); return true;
  }
  function home() { stopAuto(); stack.length = 0; go(viewHome); }
  function syncBack() { $('#back').style.display = stack.length > 1 ? '' : 'none'; }
  window.goBack = goBack;
  $('#back').onclick = goBack;
  const setTitle = t => { $('#title').textContent = t; };
  let menuFn = null;
  $('#menu').onclick = () => menuFn && menuFn();

  // ---------- Helaian bawah (sheet) ----------
  let sheetEl = null;
  function sheet(html, bind) {
    closeSheet();
    sheetEl = document.createElement('div'); sheetEl.className = 'sheet-bg';
    sheetEl.innerHTML = `<div class="sheet">${html}</div>`;
    sheetEl.onclick = e => { if (e.target === sheetEl) closeSheet(); };
    document.body.appendChild(sheetEl);
    bind && bind(sheetEl.querySelector('.sheet'));
  }
  function closeSheet() { if (!sheetEl) return false; sheetEl.remove(); sheetEl = null; return true; }
  function options(title, opts) {
    sheet(`<h2>${esc(title)}</h2>` + opts.map((o, i) => `<button class="opt" data-i="${i}" ${o.danger ? 'style="color:var(--bad)"' : ''}>${esc(o.label)}</button>`).join(''), s => {
      s.querySelectorAll('.opt').forEach(b => b.onclick = () => { closeSheet(); opts[+b.dataset.i].fn(); });
    });
  }
  function ask(title, value, cb, chips) {
    sheet(`<h2>${esc(title)}</h2><input type="text" id="askv" value="${esc(value || '')}">` +
      (chips ? `<div class="chips" style="margin-top:10px">${chips.map(c => `<button class="chip" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : '') +
      `<div class="row" style="margin-top:14px"><button class="btn grow" id="askc">Batal</button><button class="btn pri grow" id="asko">Simpan</button></div>`, s => {
        const i = s.querySelector('#askv'); setTimeout(() => i.focus(), 50);
        s.querySelectorAll('.chip').forEach(c => c.onclick = () => { i.value = c.dataset.v; });
        s.querySelector('#askc').onclick = closeSheet;
        s.querySelector('#asko').onclick = () => { const v = i.value.trim(); if (!v) return; closeSheet(); cb(v); };
      });
  }
  function confirmBox(title, msg, yes, cb) {
    sheet(`<h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="row"><button class="btn grow" id="cn">Batal</button><button class="btn bad grow" id="cy">${esc(yes)}</button></div>`, s => {
      s.querySelector('#cn').onclick = closeSheet; s.querySelector('#cy').onclick = () => { closeSheet(); cb(); };
    });
  }

  // ---------- Auto-hantar ----------
  let autoT = null;
  function stopAuto() { if (autoT) { clearInterval(autoT); autoT = null; } }

  // ================= PAPARAN =================
  function viewHome() {
    setTitle('My Remote');
    menuFn = () => options('Menu', [
      { label: '🔎 Semak keupayaan telefon', fn: () => showWelcome(true) },
      { label: '📡 Hub IR (WiFi)', fn: () => go(viewHub) },
      { label: '💾 Sandaran & pulih', fn: () => go(viewBackup) },
      { label: '⚙️ Tetapan', fn: () => go(viewSettings) },
      { label: 'ℹ️ Tentang app', fn: () => go(viewAbout) },
    ]);
    const ir = hasIR();
    let h = `<div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:6px"><span class="status ${ir ? 'on' : 'off'}">${ir ? '● Pemancar IR dikesan' : (BR ? '● Tiada pemancar IR' : '● Mod demo (pelayar)')}</span>${hubUrl() ? `<span class="status on">● Hub IR${useHub() ? ' (aktif)' : ''}</span>` : ''}</div>`;
    if (!store.remotes.length) {
      h += `<div class="empty"><div class="ic">📡</div><p><b>Belum ada alat kawalan.</b><br>Tekan <b>＋ Tambah alat</b> untuk pilih peranti dan jenama, kemudian uji isyarat satu persatu.</p></div>`;
    } else {
      h += `<div class="list">` + store.remotes.map((r, i) => `<div class="item" data-i="${i}"><span style="font-size:28px">${esc(r.icon || '📡')}</span><div class="grow"><b>${esc(r.name)}</b><div class="muted">${esc(r.brand)} · ${esc(r.model || '')}</div></div><span class="muted">›</span></div>`).join('') + `</div>`;
    }
    h += `<button class="fab" id="add">＋ Tambah alat</button>`;
    V.innerHTML = h;
    V.querySelectorAll('.item').forEach(el => el.onclick = () => { const r = store.remotes[+el.dataset.i]; go(r.kind === 'bt' ? viewBt : viewRemote, r.id); });
    $('#add').onclick = () => go(viewCategories);
  }

  async function viewCategories() {
    setTitle('Pilih jenis peranti'); menuFn = null;
    V.innerHTML = '<p class="muted">Memuatkan…</p>';
    const idx = await loadIndex();
    const main = idx.categories.slice(0, 18), more = idx.categories.slice(18);
    const tile = c => `<div class="tile" data-c="${c.id}"><span class="ic">${c.icon}</span><b>${esc(c.label)}</b><div class="muted">${c.brands.length} jenama</div></div>`;
    V.innerHTML = `<div class="grid" style="margin-bottom:12px"><div class="tile" id="rec" style="border-color:var(--pri)"><span class="ic">🎙️</span><b>Rakam remote sendiri</b><div class="muted">Guna Hub IR</div></div><div class="tile" id="btr" style="border-color:var(--pri)"><span class="ic">🎮</span><b>Remote Bluetooth</b><div class="muted">Android TV / TV box</div></div></div>
      <h3 class="muted" style="margin:6px 0 10px">Pilih daripada pangkalan data</h3><div class="grid">${main.map(tile).join('')}</div>
      <h3 class="muted" style="margin:20px 0 10px">Lain-lain jenis</h3><div class="grid">${more.map(tile).join('')}</div>
      <p class="muted" style="margin-top:16px">Data kod IR: ${esc(idx.source)} · ${esc(idx.generated)}</p>`;
    V.querySelectorAll('.tile[data-c]').forEach(t => t.onclick = () => go(viewBrands, t.dataset.c));
    $('#rec').onclick = newRecorded;
    $('#btr').onclick = () => ask('Nama remote Bluetooth', 'TV Box', name => {
      const r = { id: uid(), kind: 'bt', name, icon: '🎮', brand: 'Bluetooth', model: 'Remote HID', addr: null, created: Date.now() };
      store.remotes.push(r); save(); stack.length = 0; go(viewHome); go(viewBt, r.id);
    }, ['TV Box', 'Android TV', 'Astro Ulti', 'Mi Box']);
  }

  async function viewBrands(cid) {
    await loadIndex(); const c = catOf(cid);
    setTitle(c.label); menuFn = null;
    V.innerHTML = `<input type="search" id="q" placeholder="Cari jenama…">
      <div class="card" style="margin-top:12px;cursor:pointer" id="scan"><div class="row"><span style="font-size:26px">🔍</span><div class="grow"><b>Tak pasti jenama? Imbas semua</b><div class="muted">Cuba ${c.powerCount} isyarat kuasa berbeza dari semua jenama</div></div><span>›</span></div></div>
      <div class="list" id="bl"></div>`;
    const draw = q => {
      q = (q || '').toLowerCase();
      const items = c.brands.filter(b => !q || b.name.toLowerCase().includes(q));
      $('#bl').innerHTML = items.map(b => `<div class="item" data-b="${b.id}"><div class="grow"><b>${esc(b.name)}</b></div><span class="badge">${b.sets} set</span></div>`).join('') || '<div class="item muted">Tiada padanan. Cuba "Imbas semua".</div>';
      $('#bl').querySelectorAll('.item[data-b]').forEach(el => el.onclick = () => go(viewWizard, cid, el.dataset.b, 0));
    };
    draw(''); $('#q').oninput = e => draw(e.target.value);
    $('#scan').onclick = () => go(viewScanAll, cid, 0);
  }

  // Pilih butang ujian bagi satu set
  function testKeys(cid, set) {
    const order = { acs: ['power', 'on', 'off', 'temp_up', 'mode'], fans: ['power', 'on', 'off', 'fan', 'swing'], led_lighting: ['power', 'on', 'off'] }[cid] || ['power', 'on', 'off', 'vol_up', 'mute', 'ch_up'];
    const out = [];
    for (const k of order) { const b = set.b.find(x => canon(x[0]) === k); if (b && !out.includes(b)) out.push(b); if (out.length >= 4) break; }
    for (const b of set.b) { if (out.length >= 3) break; if (!out.includes(b)) out.push(b); }
    return out;
  }

  async function viewWizard(cid, bid, idx, expanded) {
    await loadIndex(); const c = catOf(cid);
    const data = await getJSON(`db/${cid}/${bid}.json`);
    const sets = data.sets; idx = Math.max(0, Math.min(idx, sets.length - 1));
    const set = sets[idx];
    stack[stack.length - 1][1] = [cid, bid, idx, expanded];
    setTitle(`${data.brand} — uji isyarat`); menuFn = null;
    const keys = testKeys(cid, set);
    V.innerHTML = `
      <div class="card">
        <div class="row"><div class="grow"><b>Set ${idx + 1} / ${sets.length}</b><div class="muted">${esc(set.model)} · ${set.b.length} butang</div></div><span style="font-size:30px">${c.icon}</span></div>
        <div class="progress"><i style="width:${((idx + 1) / sets.length) * 100}%"></i></div>
        <div class="hint">Halakan telefon ke peranti, tekan butang ujian, kemudian lihat sama ada peranti bertindak balas.</div>
        <div class="pill">${keys.map((b, i) => `<button class="btn ${i === 0 ? 'pri' : ''} block big tk" data-i="${set.b.indexOf(b)}">▶ Uji: ${esc(pretty(b[0]))}</button>`).join('')}</div>
      </div>
      <div class="row" style="gap:10px">
        <button class="btn bad grow" id="no">✗ Tiada perubahan<br><span style="font-weight:400;font-size:13px">cuba set seterusnya</span></button>
        <button class="btn ok grow" id="yes">✓ Berfungsi<br><span style="font-weight:400;font-size:13px">simpan alat ini</span></button>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn sm grow" id="prev" ${idx === 0 ? 'disabled' : ''}>← Set sebelum</button><button class="btn sm grow" id="all">${expanded ? 'Sembunyi' : 'Semua butang'} (${set.b.length})</button></div>
      ${expanded ? `<div class="card" style="margin-top:12px"><div class="keys">${set.b.map((b, i) => `<button class="key ak" data-i="${i}">${esc(pretty(b[0]))}</button>`).join('')}</div></div>` : ''}`;
    V.querySelectorAll('.tk,.ak').forEach(el => el.onclick = () => send(set.b[+el.dataset.i], el));
    $('#no').onclick = () => {
      if (idx + 1 >= sets.length) { toast('Itu set terakhir untuk jenama ini. Cuba "Imbas semua" di senarai jenama.', 3500); return; }
      viewWizard(cid, bid, idx + 1, false); window.scrollTo(0, 0);
    };
    $('#prev').onclick = () => viewWizard(cid, bid, idx - 1, false);
    $('#all').onclick = () => viewWizard(cid, bid, idx, !expanded);
    $('#yes').onclick = () => {
      const existing = data.brand + ' ' + c.label.split(' (')[0].split(' /')[0];
      ask('Nama alat kawalan', existing, name => {
        const r = { id: uid(), name, cat: cid, icon: c.icon, brand: data.brand, bid, setId: set.id, model: set.model, buttons: set.b.map(b => ({ n: pretty(b[0]), s: b })), created: Date.now() };
        store.remotes.push(r); save(); toast('Disimpan ✓');
        stack.length = 0; go(viewHome); go(viewRemote, r.id);
      }, ['Ruang tamu', 'Bilik tidur', 'Bilik anak', 'Pejabat'].map(x => existing + ' ' + x));
    };
  }

  async function viewScanAll(cid, idx) {
    await loadIndex(); const c = catOf(cid);
    const list = await getJSON(`db/${cid}/_power.json`);
    idx = Math.max(0, Math.min(idx, list.length - 1));
    stack[stack.length - 1][1] = [cid, idx];
    const it = list[idx];
    setTitle('Imbas semua jenama'); menuFn = null;
    const auto = !!autoT;
    V.innerHTML = `<div class="card">
        <b>Isyarat ${idx + 1} / ${list.length}</b><div class="muted">Isyarat "${esc(pretty(it.b[0]))}" daripada ${esc(it.brand)} (${esc(it.model)})</div>
        <div class="progress"><i style="width:${((idx + 1) / list.length) * 100}%"></i></div>
        <div class="hint">Tekan <b>Auto</b> dan halakan telefon ke ${esc(c.label.toLowerCase())}. Bila peranti bertindak balas, tekan <b>Berhenti</b>, kemudian uji semula isyarat ini dan yang sebelumnya untuk pastikan.</div>
        <button class="btn pri block big" id="send">▶ Hantar isyarat ${idx + 1}</button>
        <div class="row" style="margin-top:10px"><button class="btn grow" id="prev" ${idx === 0 ? 'disabled' : ''}>← Sebelum</button><button class="btn grow" id="auto">${auto ? '⏸ Berhenti' : '⏵ Auto'}</button><button class="btn grow" id="next">Seterus →</button></div>
      </div>
      <button class="btn ok block" id="yes">✓ Peranti bertindak balas — guna jenama ${esc(it.brand)}</button>`;
    $('#send').onclick = e => send(it.b, e.target);
    $('#prev').onclick = () => viewScanAll(cid, idx - 1);
    $('#next').onclick = () => viewScanAll(cid, idx + 1);
    $('#auto').onclick = () => {
      if (autoT) { stopAuto(); viewScanAll(cid, idx); return; }
      let i = idx;
      const step = () => { if (i >= list.length) { stopAuto(); viewScanAll(cid, list.length - 1); toast('Imbasan selesai'); return; } viewScanAll(cid, i); send(list[i].b, $('#send')); i++; };
      autoT = setInterval(step, Math.max(1200, store.settings.autoMs)); step();
    };
    $('#yes').onclick = async () => {
      stopAuto();
      const data = await getJSON(`db/${cid}/${it.bid}.json`);
      const si = Math.max(0, data.sets.findIndex(s => s.id === it.set));
      toast(`Jenama dikenal pasti: ${it.brand}. Sahkan butang lain.`, 3000);
      replace(viewWizard, cid, it.bid, si, true);
    };
  }

  // ---------- Alat kawalan ----------
  const findRemote = id => store.remotes.find(r => r.id === id);
  let editMode = false;


  // ---------- Panel aircond ----------
  function acPanel(r, used, key) {
    const det = ACEngine.detectProtocol(r.buttons);
    const tm = det ? null : ACEngine.tempMap(r.buttons);
    const st = Object.assign({ temp: 24, mode: 'cool', fan: 'auto', power: true, sleep: false }, r.ac || {});
    const MODE = { cool: ['❄️', 'Sejuk'], dry: ['💧', 'Kering'], fan: ['🌀', 'Kipas'], auto: ['♻️', 'Auto'], heat: ['☀️', 'Panas'], any: ['❄️', ''] };
    const FAN = { auto: 'Auto', low: 'Rendah', med: 'Sederhana', high: 'Tinggi' };
    const nm = i => r.buttons[i].n.toLowerCase().replace(/_/g, ' ');
    const findAll = rx => r.buttons.map((b, i) => i).filter(i => rx.test(nm(i)) && !ACEngine.parseTempName(r.buttons[i].n));
    // butang asal untuk fungsi yang tiada penjana
    const pwI = ['power', 'on', 'off'].map(c => r.buttons.findIndex(b => canon(b.n) === c));
    const modeBtns = findAll(/^mode\b|^(cool|cold|dry|heat|auto|fan only)( mode)?$|^mode (cool|cold|dry|fan|heat|auto)/);
    const fanBtns = findAll(/^fan\b|^speed|fan (auto|max|med|low|hi|lo|high)|^wind/).filter(i => !modeBtns.includes(i));
    const swingI = r.buttons.findIndex(b => /swing|blade|louver|osc|flap|vane/i.test(b.n));
    const timerBtns = r.buttons.map((b, i) => i).filter(i => /timer|pemasa/i.test(r.buttons[i].n) || canon(r.buttons[i].n) === 'timer' || (!det && /^sleep[ _]?\d+ ?h/i.test(r.buttons[i].n)));
    const sleepI = r.buttons.findIndex(b => /^sleep( on| off)?$/i.test(b.n.replace(/_/g, ' ')) || canon(b.n) === 'sleep');
    const tUp = r.buttons.findIndex(b => canon(b.n) === 'temp_up'), tDn = r.buttons.findIndex(b => canon(b.n) === 'temp_dn');
    let tmodes = tm ? Object.keys(tm) : [];
    const temps = () => { const m = tm[tmodes.includes(st.mode) ? st.mode : tmodes[0]]; return Object.keys(m).map(Number).sort((a, b) => a - b); };
    const knownTemp = !!(det || tm);
    const mk = (id, ic, lab, cls) => `<button class="key round ${cls || ''}" id="${id}"><span class="i">${ic}</span>${lab ? `<span>${lab}</span>` : ''}</button>`;
    const canMode = det || (tm && tmodes.length > 1) || modeBtns.length;
    const canFan = det || fanBtns.length;
    const canSwing = det || swingI >= 0, canSleep = !det && sleepI >= 0, canTimer = det || timerBtns.length;
    const canTemp = knownTemp || tUp >= 0 || tDn >= 0;
    let html = `<div class="acdisp ${st.power ? '' : 'off'}" id="acd"></div>
      <div class="rrow">${canTemp ? mk('acm', '−', '', 'big') : '<span></span>'}${mk('acp', '⏻', '', 'big pw')}${canTemp ? mk('aca', '+', '', 'big') : '<span></span>'}</div>
      <div class="keys k4">${canMode ? mk('acmo', '⚙️', 'Mod') : ''}${canFan ? mk('acf', '🌀', 'Kipas') : ''}${canSwing ? mk('acs', '↕️', 'Ayun') : ''}${canTimer ? mk('act', '⏲️', 'Pemasa') : ''}${canSleep ? mk('acsl', '🌙', 'Tidur') : ''}</div>`;
    const rest = r.buttons.map((b, i) => i);
    html += `<details class="card" style="margin-top:4px"><summary><b>Butang asal remote (${rest.length})</b> <span class="muted">— rakaman keadaan tetap</span></summary><div class="keys" style="margin-top:12px">${rest.map(i => key(i)).join('')}</div></details>`;
    if (det) html += `<p class="muted" style="text-align:center">🎛 Isyarat dijana mengikut protokol ${esc(det.P.name)}</p>`;
    else if (tm) html += `<p class="muted" style="text-align:center">🎛 Suhu dipilih daripada butang suhu remote</p>`;
    function timerLeft() {
      if (!st.timerAt) return '';
      const ms = st.timerAt - Date.now();
      if (ms <= 0) { if (st.timerHours) { st.power = !st.power; } st.timerAt = null; st.timerHours = null; st.timer = 0; commitQuiet(); return ''; }
      const m = Math.ceil(ms / 60000);
      return `<span>⏲ ${st.power ? 'Mati' : 'Hidup'} dalam ${m >= 60 ? Math.floor(m / 60) + 'j ' : ''}${m % 60}m</span>`;
    }
    function commitQuiet() { r.ac = Object.assign({}, r.ac || {}, { timerAt: null, timer: 0, timerHours: null, power: st.power }); save(); }
    function draw() {
      const d = $('#acd'); if (!d) return;
      const md = MODE[st.mode] || MODE.cool;
      d.className = 'acdisp' + (st.power ? '' : ' off');
      d.innerHTML = `<div class="acstate">${st.power ? 'HIDUP' : 'MATI'}${det ? '' : ' <span style="opacity:.7">(anggaran)</span>'}</div>
        <div class="actemp">${knownTemp ? st.temp : '—'}<small>°C</small></div>
        <div class="acinfo">${md[1] ? `<span>${md[0]} ${md[1]}</span>` : ''}${det || fanBtns.length ? `<span>🌀 ${esc(det ? FAN[st.fan] : (st.fanName || 'Kipas'))}</span>` : ''}${st.sleep ? '<span>🌙 Tidur</span>' : ''}${timerLeft()}</div>`;
    }
    const commit = () => { r.ac = { temp: st.temp, mode: st.mode, fan: st.fan, power: st.power, sleep: st.sleep, fanName: st.fanName, timer: st.timer, timerAt: st.timerAt, timerHours: st.timerHours }; save(); draw(); };
    clearInterval(acPanel.tick); acPanel.tick = setInterval(() => { if (!document.getElementById('acd')) clearInterval(acPanel.tick); else if (st.timerAt) draw(); }, 30000);
    const gen = (cmd, el) => { send(['AC', 38000, det.P.encode(st, cmd)], el); commit(); };
    const btn = (i, el) => { if (i >= 0) { send(r.buttons[i].s, el); return true; } return false; };
    function bind() {
      draw();
      const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = () => f(e); };
      on('acp', el => {
        if (det) { st.power = !st.power; gen(1, el); return; }
        const [p, o, f] = pwI;
        if (p >= 0) btn(p, el); else if (st.power && f >= 0) btn(f, el); else if (o >= 0) btn(o, el);
        st.power = !st.power; commit();
      });
      const stepT = (dir, el) => {
        if (!st.power) { st.power = true; }
        if (det) { st.temp = Math.max(det.P.min, Math.min(det.P.max, st.temp + dir)); gen(2, el); return; }
        if (tm) {
          const ts = temps(); let i = ts.indexOf(st.temp);
          if (i < 0) i = ts.findIndex(t => t >= st.temp); if (i < 0) i = ts.length - 1;
          i = Math.max(0, Math.min(ts.length - 1, i + (ts.includes(st.temp) ? dir : 0)));
          st.temp = ts[i]; const m = tm[tmodes.includes(st.mode) ? st.mode : tmodes[0]];
          btn(m[st.temp], el); commit(); return;
        }
        btn(dir > 0 ? tUp : tDn, el); commit();
      };
      on('aca', el => stepT(1, el)); on('acm', el => stepT(-1, el));
      on('acmo', el => {
        if (det) { const ms = det.P.modes.map(m => m[0]); st.mode = ms[(ms.indexOf(st.mode) + 1) % ms.length]; gen(6, el); return; }
        if (tm && tmodes.length > 1) { st.mode = tmodes[(tmodes.indexOf(st.mode) + 1) % tmodes.length]; stepT(0, el); return; }
        st.modeIdx = ((st.modeIdx || 0) + 1) % modeBtns.length; const i = modeBtns[st.modeIdx];
        btn(i, el); const n = nm(i); st.mode = /dry/.test(n) ? 'dry' : /fan/.test(n) ? 'fan' : /heat|hot/.test(n) ? 'heat' : /auto|smart/.test(n) ? 'auto' : 'cool'; commit();
      });
      on('acf', el => {
        if (det) { const fs = det.P.fans.map(f => f[0]); st.fan = fs[(fs.indexOf(st.fan) + 1) % fs.length]; gen(0x11, el); return; }
        st.fanIdx = ((st.fanIdx == null ? -1 : st.fanIdx) + 1) % fanBtns.length; const i = fanBtns[st.fanIdx]; btn(i, el); st.fanName = pretty(r.buttons[i].n).replace(/^fan\s*/i, '') || 'Kipas'; commit();
      });
      on('acs', el => { if (det) gen(7, el); else btn(swingI, el); });
      on('act', el => {
        const setT = h => { st.timer = h; st.timerHours = h || null; st.timerAt = h ? Date.now() + h * 3600000 : null; };
        if (det) {
          options(st.power ? 'Matikan aircond selepas…' : 'Hidupkan aircond selepas…', [
            ...(st.timerAt ? [{ label: '✖ Batal pemasa', danger: true, fn: () => { setT(0); gen(0, el); toast('Pemasa dibatalkan'); } }] : []),
            ...det.P.timerHours.map(h => ({ label: `⏲ ${h < 1 ? '30 minit' : (h % 1 ? Math.floor(h) + ' jam 30 minit' : h + ' jam')}`, fn: () => { setT(h); gen(5, el); toast(`Pemasa ${h} jam ditetapkan`); } })),
          ]);
          return;
        }
        if (timerBtns.length === 1) { btn(timerBtns[0], el); toast('Butang pemasa dihantar — tekan lagi untuk tukar tempoh pada aircond'); return; }
        options('Pemasa', timerBtns.map(i => ({ label: '⏲ ' + pretty(r.buttons[i].n), fn: () => {
          btn(i, el); const m = r.buttons[i].n.match(/(\d+(?:\.\d+)?)\s*h/i);
          if (m) { setT(+m[1]); commit(); } else if (/off|cancel|batal/i.test(r.buttons[i].n)) { setT(0); commit(); }
        } })));
      });
      on('acsl', el => { st.sleep = !st.sleep; if (det) gen(5, el); else { btn(sleepI, el); commit(); } });
    }
    return { html, bind };
  }

  function viewRemote(id) {
    const r = findRemote(id); if (!r) return home();
    setTitle(r.name);
    menuFn = () => options(r.name, [
      { label: editMode ? '✓ Selesai edit butang' : '✎ Edit butang', fn: () => { editMode = !editMode; rerender(); } },
      { label: r.view === 'buttons' ? '🎛 Paparan panel' : '🔢 Paparan semua butang', fn: () => { r.view = r.view === 'buttons' ? '' : 'buttons'; save(); rerender(); } },
      { label: '＋ Tambah butang baharu', fn: () => addButton(r) },
      { label: '🎙 Rakam butang berturut-turut (Hub)', fn: () => go(viewLearnBatch, r.id, r.tpl || tplFor(r.cat), 0) },
      { label: '✏️ Namakan semula alat', fn: () => ask('Nama alat kawalan', r.name, v => { r.name = v; save(); rerender(); }) },
      { label: '🔁 Cuba set kod lain (jenama sama)', fn: () => retrySets(r) },
      { label: '🗑 Padam alat ini', danger: true, fn: () => confirmBox('Padam alat?', `"${r.name}" akan dipadam.`, 'Padam', () => { store.remotes = store.remotes.filter(x => x !== r); save(); home(); }) },
    ]);
    const used = new Set();
    const by = c => { const i = r.buttons.findIndex((b, j) => !used.has(j) && canon(b.n) === c); if (i >= 0) used.add(i); return i; };
    const key = (i, extra, cls) => {
      if (i < 0) return '<span></span>';
      const b = r.buttons[i]; const c = canon(b.n); const m = c && kmeta(c);
      const ic = m && m[2] && !/^n\d$/.test(c) ? `<span class="i">${m[2]}</span>` : '';
      const lab = (extra != null ? extra : pretty(b.n));
      return `<button class="key ${cls || ''} ${editMode ? 'edit' : ''} ${c === 'power' || c === 'off' || c === 'on' ? 'power' : ''}" data-i="${i}">${ic}${lab ? `<span>${esc(lab)}</span>` : ''}</button>`;
    };
    const tabs = (list, cur) => `<div class="rtabs">${list.map(([k, l]) => `<button data-rt="${k}" class="${k === cur ? 'act' : ''}">${l}</button>`).join('')}</div>`;
    let h = '';
    if (editMode) h += `<div class="hint">Mod edit: tekan mana-mana butang untuk tetapkan isyarat, namakan semula atau padam. <a href="#" id="done">Selesai</a></div>`;
    const isAc = r.cat === 'acs' && r.view !== 'buttons';
    let acCtl = null;
    if (isAc) { const o = acPanel(r, used, key); h += o.html; acCtl = o; }
    else if (r.view !== 'buttons' && r.buttons.length) {
      // ---- Panel umum (TV, dekoder, TV box, kipas, lampu, dll.) ----
      const pw = by('power'), on = by('on'), off = by('off');
      const mu = by('mute');
      const left = (() => { for (const c of ['input', 'home', 'menu']) { const i = by(c); if (i >= 0) return i; } return -1; })();
      const top = [left, pw >= 0 ? pw : on, mu];
      if (top.some(i => i >= 0)) h += `<div class="rrow">${key(top[0], null, 'round')}${top[1] >= 0 ? key(top[1], '', 'round big pw') : '<span></span>'}${key(top[2], '', 'round')}</div>`;
      const onoff = [pw >= 0 ? on : -1, off].filter(i => i >= 0 && !(i === on && pw < 0));
      if (onoff.length) h += `<div class="rrow2">${onoff.map(i => key(i, null, 'wide')).join('')}</div>`;
      const vu = by('vol_up'), vd = by('vol_dn'), cu = by('ch_up'), cd = by('ch_dn');
      const tu = by('temp_up'), td = by('temp_dn'), bu = by('bright_up'), bd = by('bright_dn');
      const pill = (u, d, label) => (u >= 0 || d >= 0) ? `<div class="vpill">${key(u, '+', 'pk')}<div class="pl">${label}</div>${key(d, '−', 'pk')}</div>` : '<span></span>';
      const mid = (() => { for (const c of ['menu', 'home', 'back', 'fan', 'swing', 'mode']) { const i = by(c); if (i >= 0) return i; } return -1; })();
      if (vu >= 0 || vd >= 0 || cu >= 0 || cd >= 0 || tu >= 0 || bu >= 0)
        h += `<div class="rrow">${pill(vu >= 0 || vd >= 0 ? vu : bu, vu >= 0 || vd >= 0 ? vd : bd, vu >= 0 || vd >= 0 ? 'Volume' : 'Cerah')}${key(mid, null, 'round')}${pill(cu >= 0 || cd >= 0 ? cu : tu, cu >= 0 || cd >= 0 ? cd : td, cu >= 0 || cd >= 0 ? 'Channel' : 'Suhu')}</div>`;
      else if (mid >= 0) used.delete(mid);
      const feat = ['fan', 'swing', 'mode', 'timer', 'sleep'].map(by).filter(i => i >= 0);
      if (feat.length) h += `<div class="keys k4">${feat.map(i => key(i, null, 'round')).join('')}</div>`;
      // tab: 123 / Menu / Lain-lain
      const has = c => r.buttons.some((b, j) => !used.has(j) && canon(b.n) === c);
      const hasNum = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].filter(n => has('n' + n)).length >= 6;
      const hasNav = ['up', 'down', 'left', 'right', 'ok'].filter(has).length >= 3;
      let numHtml = '', navHtml = '';
      if (hasNum) { const ni = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => by('n' + n)); const z = by('n0'); numHtml = `<div class="keys">${ni.map(i => key(i, null, 'round')).join('')}<span></span>${key(z, null, 'round')}<span></span></div>`; }
      if (hasNav) {
        const [u, d, l, rr, ok] = ['up', 'down', 'left', 'right', 'ok'].map(by);
        const extra = ['back', 'home', 'menu', 'input'].map(by).filter(i => i >= 0);
        navHtml = `<div class="dpad">${'<span></span>'}${key(u, '')}<span></span>${key(l, '')}${key(ok, 'OK', 'ok')}${key(rr, '')}<span></span>${key(d, '')}<span></span></div>${extra.length ? `<div class="keys" style="margin-top:12px">${extra.map(i => key(i)).join('')}</div>` : ''}`;
      }
      const rest = r.buttons.map((b, i) => i).filter(i => !used.has(i));
      const restHtml = rest.length ? `<div class="keys">${rest.map(i => key(i)).join('')}</div>` : '<p class="muted">Tiada butang lain.</p>';
      const tl = []; if (hasNum) tl.push(['num', '123']); if (hasNav) tl.push(['nav', 'Menu']); if (rest.length) tl.push(['rest', tl.length ? `Lain-lain (${rest.length})` : `Butang (${rest.length})`]);
      if (tl.length) {
        let cur = r.tab && tl.some(t => t[0] === r.tab) ? r.tab : (hasNav ? 'nav' : tl[0][0]);
        if (tl.length > 1) h += tabs(tl, cur);
        h += `<div class="rtab" data-p="num" ${cur === 'num' ? '' : 'hidden'}>${numHtml}</div><div class="rtab" data-p="nav" ${cur === 'nav' ? '' : 'hidden'}>${navHtml}</div><div class="rtab" data-p="rest" ${cur === 'rest' ? '' : 'hidden'}>${restHtml}</div>`;
      }
    } else if (r.buttons.length) {
      h += `<div class="keys">${r.buttons.map((b, i) => key(i)).join('')}</div>`;
    }
    if (!r.buttons.length) h += `<div class="empty"><div class="ic">🎙️</div><p>Belum ada butang. Rakam butang dari remote asal menggunakan Hub IR.</p><button class="btn pri" id="recb">Mula rakam butang</button></div>`;
    if (editMode || !r.buttons.length) h += `<button class="btn block" id="addb" style="margin-top:6px">＋ Tambah butang baharu</button>`;
    h += `<p class="muted" style="margin-top:18px;text-align:center">${esc(r.brand)} · ${esc(r.model || '')} · ${r.buttons.length} butang · tekan lama butang untuk edit</p>`;
    V.innerHTML = `<div class="remote">${h}</div>`;
    V.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { r.tab = b.dataset.rt; save(); V.querySelectorAll('[data-rt]').forEach(x => x.classList.toggle('act', x === b)); V.querySelectorAll('.rtab').forEach(p => p.hidden = p.dataset.p !== r.tab); });
    if (acCtl) acCtl.bind();
    V.querySelectorAll('.key[data-i]').forEach(el => {
      const i = +el.dataset.i; let lp = null, long = false;
      el.addEventListener('touchstart', () => { long = false; lp = setTimeout(() => { long = true; vibrate(); keyMenu(r, i); }, 550); }, { passive: true });
      el.addEventListener('touchend', () => clearTimeout(lp));
      el.addEventListener('touchmove', () => clearTimeout(lp), { passive: true });
      el.addEventListener('contextmenu', e => { e.preventDefault(); if (!long) keyMenu(r, i); long = true; });
      el.onclick = () => { if (long) { long = false; return; } if (editMode) keyMenu(r, i); else send(r.buttons[i].s, el); };
    });
    const d = $('#done'); if (d) d.onclick = e => { e.preventDefault(); editMode = false; rerender(); };
    const ab = $('#addb'); if (ab) ab.onclick = () => addButton(r);
    const rb = $('#recb'); if (rb) rb.onclick = () => go(viewLearnBatch, r.id, r.tpl || tplFor(r.cat), 0);
  }

  function keyMenu(r, i) {
    const b = r.buttons[i];
    options(`Butang "${pretty(b.n)}"`, [
      { label: '▶ Uji hantar', fn: () => send(b.s) },
      { label: '📡 Tetapkan isyarat lain', fn: () => go(viewAssign, r.id, i, null, hubUrl() ? 'learn' : (r.bid ? 'brand' : 'all')) },
      { label: '✏️ Namakan semula', fn: () => ask('Nama butang', b.n, v => { b.n = v; save(); rerender(); }, quickNames(r)) },
      { label: '⧉ Gandakan butang', fn: () => { r.buttons.splice(i + 1, 0, { n: b.n + ' 2', s: b.s }); save(); rerender(); } },
      { label: `ℹ️ ${sigLabel(b.s)}`, fn: () => { } },
      { label: '🗑 Padam butang', danger: true, fn: () => { r.buttons.splice(i, 1); save(); rerender(); } },
    ]);
  }
  function quickNames(r) {
    return r.cat === 'acs' ? ['Power', 'Off', 'Temp+', 'Temp-', 'Mode', 'Fan', 'Swing', 'Sleep', 'Timer', 'Cool', 'Dry']
      : r.cat === 'fans' ? ['Power', 'Speed', 'Swing', 'Timer', 'Mode', 'Light']
        : r.cat === 'led_lighting' ? ['On', 'Off', 'Brighter', 'Dimmer', 'Warm', 'Cool', 'Night', 'Timer']
          : ['Power', 'Vol+', 'Vol-', 'Mute', 'Ch+', 'Ch-', 'Up', 'Down', 'Left', 'Right', 'OK', 'Back', 'Home', 'Menu', 'Input', 'Netflix', 'YouTube'];
  }
  function addButton(r) {
    ask('Nama butang baharu', '', name => go(viewAssign, r.id, -1, name, hubUrl() ? 'learn' : (r.bid ? 'brand' : 'all')), quickNames(r));
  }
  async function retrySets(r) {
    if (!r.bid) { toast('Alat ini dirakam sendiri — tiada set kod jenama.'); return; }
    try {
      const data = await getJSON(`db/${r.cat}/${r.bid}.json`);
      const si = Math.max(0, data.sets.findIndex(s => s.id === r.setId));
      toast('Ini akan buat alat kawalan baharu. Alat sedia ada tidak terjejas.', 3000);
      go(viewWizard, r.cat, r.bid, si + 1 < data.sets.length ? si + 1 : 0, false);
    } catch (e) { toast('Data jenama tidak ditemui'); }
  }

  // ---------- Tetapkan isyarat ----------
  async function viewAssign(rid, bi, newName, tab, page) {
    const r = findRemote(rid); if (!r) return home();
    const target = bi >= 0 ? r.buttons[bi].n : newName;
    setTitle(`Isyarat untuk "${pretty(target)}"`); menuFn = null;
    page = page || 1;
    const commit = sig => {
      if (bi >= 0) r.buttons[bi].s = sig; else r.buttons.push({ n: target, s: sig });
      save(); toast('Isyarat disimpan ✓'); stopAuto(); goBack();
    };
    const tabs = `<div class="tabs"><button data-t="learn" class="${tab === 'learn' ? 'act' : ''}">🎙 Rakam</button>${r.bid ? `<button data-t="brand" class="${tab === 'brand' ? 'act' : ''}">Kod jenama ini</button>` : ''}<button data-t="scan" class="${tab === 'scan' ? 'act' : ''}">Imbas kod</button><button data-t="all" class="${tab === 'all' ? 'act' : ''}">Jenama lain</button></div>`;
    const bindTabs = () => V.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { stopAuto(); stack[stack.length - 1][1] = [rid, bi, newName, b.dataset.t]; viewAssign(rid, bi, newName, b.dataset.t); });
    stack[stack.length - 1][1] = [rid, bi, newName, tab, page];

    if (tab === 'learn') {
      if (!hubUrl()) {
        V.innerHTML = tabs + `<div class="card"><b>Hub IR belum ditetapkan</b><p class="muted">Untuk merakam isyarat dari remote asal (atau dari telefon lain yang ada IR), anda perlu My Remote Hub (ESP32 + penerima IR) pada WiFi yang sama.</p><button class="btn pri block" id="gohub">Tetapkan Hub IR</button></div>`;
        bindTabs(); $('#gohub').onclick = () => go(viewHub); return;
      }
      const L = viewAssign.lastLearn && viewAssign.lastLearn.rid === rid ? viewAssign.lastLearn : null;
      V.innerHTML = tabs + `<div class="card"><div class="hint">1. Tekan <b>Mula rakam</b>.<br>2. Halakan remote asal ke Hub (jarak 5–30 cm).<br>3. Tekan butang <b>${esc(pretty(target))}</b> pada remote sekali.</div>
        <button class="btn pri block big" id="lrn">🎙 Mula rakam (10 s)</button><div id="lst" class="muted" style="margin-top:10px;text-align:center">${L ? `Dirakam: <b>${esc(L.proto || 'RAW')}</b> ${esc(L.value || '')} · ${L.sig[2].length} denyut` : ''}</div>
        ${L ? `<div class="row" style="margin-top:10px"><button class="btn grow" id="ltx">▶ Uji hantar</button><button class="btn ok grow" id="luse">✓ Simpan</button></div>` : ''}</div>`;
      bindTabs();
      $('#lrn').onclick = async () => {
        const b = $('#lrn'); b.disabled = true; b.textContent = '⏳ Menunggu isyarat… tekan butang remote sekarang'; vibrate();
        const res = await learn(target, 10000);
        if (res.error) { toast(res.error, 3000); viewAssign.lastLearn = null; }
        else { viewAssign.lastLearn = Object.assign({ rid }, res); vibrate(); toast('Isyarat dirakam ✓'); }
        viewAssign(rid, bi, newName, 'learn');
      };
      const lt = $('#ltx'); if (lt) lt.onclick = e => send(L.sig, e.target);
      const lu = $('#luse'); if (lu) lu.onclick = () => { viewAssign.lastLearn = null; commit(L.sig); };
      return;
    }
    if (tab === 'brand' || tab === 'all') {
      let cands = [];
      const want = canon(target), wl = String(target).toLowerCase().replace(/[_\s]/g, '');
      const score = (b, setId) => (canon(b[0]) && canon(b[0]) === want ? 0 : b[0].toLowerCase().replace(/[_\s]/g, '') === wl ? 0 : b[0].toLowerCase().includes(wl) ? 1 : 3) + (setId === r.setId ? 0 : 0.5);
      V.innerHTML = tabs + '<p class="muted">Memuatkan…</p>'; bindTabs();
      if (tab === 'brand') {
        const data = await getJSON(`db/${r.cat}/${r.bid}.json`);
        for (const s of data.sets) for (const b of s.b) cands.push({ b, src: s.model, sc: score(b, s.id) });
      } else {
        // jenama lain: hanya butang yang namanya sepadan, dari semua jenama dalam kategori
        await loadIndex(); const c = catOf(r.cat);
        const files = await Promise.all(c.brands.map(x => getJSON(`db/${r.cat}/${x.id}.json`).catch(() => null)));
        const seen = new Set();
        for (const f of files) if (f) for (const s of f.sets) for (const b of s.b) {
          const sc = score(b, s.id); if (sc >= 3) continue;
          const k = JSON.stringify(b.slice(1)); if (seen.has(k)) continue; seen.add(k);
          cands.push({ b, src: f.brand + ' · ' + s.model, sc });
        }
      }
      cands.sort((a, b) => a.sc - b.sc);
      const shown = cands.slice(0, page * 60);
      V.innerHTML = tabs + `<div class="hint">Tekan ▶ untuk uji. Bila peranti bertindak betul, tekan <b>Guna</b>. ${tab === 'all' ? 'Senarai ini mengandungi butang bernama serupa daripada semua jenama.' : 'Butang yang namanya sepadan disenaraikan dahulu.'}</div>
        <div class="list">${shown.map((c, i) => `<div class="item"><button class="btn sm" data-t="${i}">▶</button><div class="grow"><b>${esc(pretty(c.b[0]))}</b><div class="muted mono">${esc(c.src)} · ${esc(sigLabel(c.b))}</div></div><button class="btn sm pri" data-u="${i}">Guna</button></div>`).join('') || '<div class="item muted">Tiada calon. Cuba tab lain.</div>'}</div>
        ${cands.length > shown.length ? `<button class="btn block" id="more" style="margin-top:10px">Tunjuk lagi (${cands.length - shown.length})</button>` : ''}`;
      bindTabs();
      V.querySelectorAll('[data-t]').forEach(el => { if (el.dataset.t.length < 6 && /^\d+$/.test(el.dataset.t)) el.onclick = () => send(shown[+el.dataset.t].b, el); });
      V.querySelectorAll('[data-u]').forEach(el => el.onclick = () => commit(shown[+el.dataset.u].b.slice()));
      const m = $('#more'); if (m) m.onclick = () => viewAssign(rid, bi, newName, tab, page + 1);
      return;
    }

    // ---- Imbas kod: protokol + alamat dari alat ini, ubah arahan satu persatu ----
    const pairs = []; const seen = new Set();
    for (const b of r.buttons) { const s = b.s; if (typeof s[1] !== 'string') continue; const k = s[1] + ':' + s[2]; if (!seen.has(k)) { seen.add(k); pairs.push({ p: s[1], a: s[2] >>> 0, cmds: [] }); } pairs.find(x => x.p === s[1] && x.a === (s[2] >>> 0)).cmds.push(s[3] >>> 0); }
    if (!pairs.length) {
      V.innerHTML = tabs + `<div class="card"><b>Imbasan tidak tersedia</b><p class="muted">Alat ini menggunakan isyarat mentah (raw) — biasanya aircond — yang tidak boleh diimbas mengikut nombor arahan. Guna tab "Kod jenama ini" atau "Jenama lain".</p></div>`;
      bindTabs(); return;
    }
    const st = viewAssign.scan && viewAssign.scan.rid === rid ? viewAssign.scan : (viewAssign.scan = { rid, pi: 0, cmd: 0 });
    const pr = pairs[Math.min(st.pi, pairs.length - 1)];
    const inv = (pr.p === 'NECext') && pr.cmds.every(c => ((c >>> 8) & 0xFF) === ((~c) & 0xFF));
    const bits = inv ? 8 : IRCodec.bitsFor(pr.p); const max = (1 << bits) - 1;
    st.cmd = Math.max(0, Math.min(st.cmd, max));
    const mk = v => inv ? ((v & 0xFF) | (((~v) & 0xFF) << 8)) : v;
    const sig = () => [target, pr.p, pr.a, mk(st.cmd)];
    const known = new Set(pr.cmds.map(c => inv ? (c & 0xFF) : c));
    V.innerHTML = tabs + `<div class="hint">Mod ini menghantar setiap kod arahan yang mungkin untuk peranti ini (protokol & alamat sama). Sesuai untuk mencari butang yang tiada dalam pangkalan data — contohnya butang tersembunyi atau fungsi khas.</div>
      <div class="card"><label class="f" style="margin-top:0">Protokol & alamat</label><div class="chips">${pairs.map((x, i) => `<button class="chip ${i === st.pi ? 'sel' : ''}" data-p="${i}">${x.p} · 0x${x.a.toString(16).toUpperCase()}</button>`).join('')}</div>
      <div style="text-align:center;margin:18px 0 6px"><div class="muted">Kod arahan</div><div style="font-size:38px;font-weight:800" class="mono">0x${st.cmd.toString(16).toUpperCase().padStart(Math.ceil(bits / 4), '0')}</div><div class="muted">${st.cmd} / ${max}${known.has(st.cmd) ? ' · <b>sudah digunakan butang lain</b>' : ''}</div></div>
      <button class="btn pri block big" id="tx">▶ Hantar kod ini</button><div class="row" style="margin-top:10px"><button class="btn grow" id="m10">−10</button><button class="btn grow" id="m1">◀ Sebelum</button><button class="btn grow" id="p1">Seterus ▶</button><button class="btn grow" id="p10">+10</button></div>
      <div class="row" style="margin-top:10px"><button class="btn grow" id="auto">${autoT ? '⏸ Berhenti' : '⏵ Auto imbas'}</button><button class="btn ok grow" id="use">✓ Guna kod ini</button></div>
      <label class="row" style="margin-top:12px;font-size:14px"><input type="checkbox" id="skip" ${st.skip !== false ? 'checked' : ''}> Langkau kod yang sudah ada pada butang lain</label></div>`;
    bindTabs();
    const nextFree = (v, d) => { v += d; while (st.skip !== false && known.has(v) && v >= 0 && v <= max) v += d > 0 ? 1 : -1; return Math.max(0, Math.min(max, v)); };
    const move = d => { st.cmd = nextFree(st.cmd, d); viewAssign(rid, bi, newName, 'scan'); };
    V.querySelectorAll('[data-p]').forEach(el => el.onclick = () => { stopAuto(); st.pi = +el.dataset.p; st.cmd = 0; viewAssign(rid, bi, newName, 'scan'); });
    $('#tx').onclick = e => send(sig(), e.target);
    $('#m1').onclick = () => move(-1); $('#p1').onclick = () => move(1);
    $('#m10').onclick = () => move(-10); $('#p10').onclick = () => move(10);
    $('#skip').onchange = e => { st.skip = e.target.checked; };
    $('#use').onclick = () => commit(sig());
    $('#auto').onclick = () => {
      if (autoT) { stopAuto(); viewAssign(rid, bi, newName, 'scan'); return; }
      const step = () => { send(sig(), $('#tx')); const n = nextFree(st.cmd, 1); if (n === st.cmd) { stopAuto(); toast('Imbasan tamat'); viewAssign(rid, bi, newName, 'scan'); return; } st.cmd = n; const keep = autoT; autoT = null; viewAssign(rid, bi, newName, 'scan'); autoT = keep; $('#auto').textContent = '⏸ Berhenti'; };
      autoT = setInterval(step, Math.max(1200, store.settings.autoMs)); step();
    };
  }

  // ---------- Rakam remote sendiri ----------
  const TEMPLATES = {
    decoder: { label: 'Dekoder Njoi / Astro', icon: '📡', cat: 'cable_boxes', keys: ['Power', 'TV', 'Mute', 'Vol+', 'Vol-', 'Ch+', 'Ch-', 'List', 'Menu', 'Up', 'Down', 'Left', 'Right', 'OK', 'Back', 'Exit', 'Info', 'Guide', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Favourite', 'Red', 'Green', 'Yellow', 'Blue'] },
    tv: { label: 'TV', icon: '📺', cat: 'tvs', keys: ['Power', 'Input', 'Vol+', 'Vol-', 'Mute', 'Ch+', 'Ch-', 'Up', 'Down', 'Left', 'Right', 'OK', 'Back', 'Home', 'Menu', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] },
    tvbox: { label: 'TV box', icon: '📦', cat: 'streaming_devices', keys: ['Power', 'Home', 'Back', 'Menu', 'Up', 'Down', 'Left', 'Right', 'OK', 'Vol+', 'Vol-', 'Mute', 'Play'] },
    ac: { label: 'Penghawa dingin', icon: '❄️', cat: 'acs', keys: ['Power', 'Off', 'Temp+', 'Temp-', 'Mode', 'Fan', 'Swing', 'Sleep', 'Timer', 'Cool_24', 'Cool_26'] },
    fan: { label: 'Kipas', icon: '🌀', cat: 'fans', keys: ['Power', 'Speed', 'Swing', 'Timer', 'Mode', 'Light'] },
    light: { label: 'Lampu', icon: '💡', cat: 'led_lighting', keys: ['On', 'Off', 'Brighter', 'Dimmer', 'Warm', 'Cool', 'Night'] },
    other: { label: 'Lain-lain', icon: '🔧', cat: 'miscellaneous', keys: ['Power'] },
  };
  const tplFor = cat => (Object.entries(TEMPLATES).find(([k, t]) => t.cat === cat) || ['other'])[0];
  function newRecorded() {
    options('Jenis peranti untuk dirakam', Object.entries(TEMPLATES).map(([k, t]) => ({
      label: `${t.icon} ${t.label}`, fn: () => ask('Nama alat kawalan', t.label === 'Dekoder Njoi / Astro' ? 'Njoi' : t.label, name => {
        const r = { id: uid(), name, cat: t.cat, icon: t.icon, brand: 'Rakaman sendiri', bid: null, setId: null, model: t.label, tpl: k, buttons: [], created: Date.now() };
        store.remotes.push(r); save(); stack.length = 0; go(viewHome); go(viewRemote, r.id);
        if (hubUrl()) go(viewLearnBatch, r.id, k, 0); else { toast('Tetapkan Hub IR dahulu untuk merakam', 3000); go(viewHub); }
      }, k === 'decoder' ? ['Njoi', 'Astro', 'Dekoder ruang tamu'] : null)
    })));
  }

  // Rakam butang satu demi satu mengikut templat
  async function viewLearnBatch(rid, tpl, idx) {
    const r = findRemote(rid); if (!r) return home();
    const keys = (TEMPLATES[tpl] || TEMPLATES.other).keys.slice();
    for (const b of r.buttons) if (!keys.includes(b.n)) keys.push(b.n);
    idx = Math.max(0, Math.min(idx, keys.length));
    stack[stack.length - 1][1] = [rid, tpl, idx];
    setTitle('Rakam: ' + r.name); menuFn = null;
    const has = n => r.buttons.some(b => b.n === n);
    const done = keys.filter(has).length;
    if (!hubUrl()) { V.innerHTML = `<div class="card"><b>Hub IR belum ditetapkan</b><p class="muted">Rakaman memerlukan My Remote Hub pada WiFi yang sama.</p><button class="btn pri block" id="gohub">Tetapkan Hub IR</button></div>`; $('#gohub').onclick = () => go(viewHub); return; }
    const cur = keys[idx];
    V.innerHTML = `<div class="card">
      ${cur !== undefined ? `<div class="muted">Butang ${idx + 1} / ${keys.length} · ${done} dirakam</div>
      <div style="font-size:34px;font-weight:800;text-align:center;margin:10px 0">${esc(pretty(cur))}${has(cur) ? ' <span style="color:var(--ok)">✓</span>' : ''}</div>
      <div class="progress"><i style="width:${(done / keys.length) * 100}%"></i></div>
      <div class="hint">Halakan remote asal (atau telefon lain yang boleh kawal peranti ini) ke Hub, tekan <b>Rakam</b>, kemudian tekan butang <b>${esc(pretty(cur))}</b> sekali.</div>
      <button class="btn pri block big" id="rec">🎙 Rakam "${esc(pretty(cur))}"</button>
      <div class="row" style="margin-top:10px"><button class="btn grow" id="prev" ${idx === 0 ? 'disabled' : ''}>← Sebelum</button>${has(cur) ? '<button class="btn grow" id="test">▶ Uji</button>' : ''}<button class="btn grow" id="skip">Langkau →</button></div>`
        : `<div style="text-align:center;padding:10px"><div style="font-size:44px">✅</div><b>Selesai</b><p class="muted">${done} butang dirakam.</p></div>`}
      </div>
      <div class="row"><button class="btn grow" id="addk">＋ Butang lain</button><button class="btn ok grow" id="fin">Selesai</button></div>
      <div class="chips" style="margin-top:12px">${keys.map((k, i) => `<button class="chip ${i === idx ? 'sel' : ''}" data-k="${i}">${has(k) ? '✓ ' : ''}${esc(pretty(k))}</button>`).join('')}</div>`;
    V.querySelectorAll('[data-k]').forEach(c => c.onclick = () => viewLearnBatch(rid, tpl, +c.dataset.k));
    $('#fin').onclick = () => { editMode = false; goBack(); };
    $('#addk').onclick = () => ask('Nama butang', '', n => go(viewAssign, rid, -1, n, 'learn'), quickNames(r));
    if (cur === undefined) return;
    $('#prev').onclick = () => viewLearnBatch(rid, tpl, idx - 1);
    $('#skip').onclick = () => viewLearnBatch(rid, tpl, idx + 1);
    const t = $('#test'); if (t) t.onclick = e => send(r.buttons.find(b => b.n === cur).s, e.target);
    $('#rec').onclick = async () => {
      const b = $('#rec'); b.disabled = true; b.textContent = '⏳ Tekan butang remote sekarang…'; vibrate();
      const res = await learn(cur, 10000);
      if (res.error) { toast(res.error, 3000); viewLearnBatch(rid, tpl, idx); return; }
      const ex = r.buttons.find(x => x.n === cur);
      if (ex) ex.s = res.sig; else r.buttons.push({ n: cur, s: res.sig });
      save(); vibrate(); toast(`"${pretty(cur)}" dirakam ✓ (${res.proto || 'RAW'})`);
      // pergi ke butang seterusnya yang belum dirakam
      let n = idx + 1; while (n < keys.length && has(keys[n])) n++;
      viewLearnBatch(rid, tpl, n);
    };
  }

  // ---------- Hub IR ----------
  async function viewHub() {
    setTitle('Hub IR (WiFi)'); menuFn = null;
    const s = store.settings;
    V.innerHTML = `<div class="card"><b>Alamat Hub</b>
      <input type="text" id="hu" placeholder="cth: 192.168.1.50" value="${esc(s.hub || '')}" inputmode="url" style="margin-top:8px">
      <div class="row" style="margin-top:10px"><button class="btn grow" id="find">🔍 Cari automatik</button><button class="btn pri grow" id="test">Simpan & uji</button></div>
      <div id="hs" class="muted" style="margin-top:10px"></div></div>
      <div class="card"><b>Hantar isyarat melalui</b><div class="chips" style="margin-top:8px">
        ${[['auto', 'Auto'], ['phone', 'IR telefon'], ['hub', 'Hub IR']].map(([k, l]) => `<button class="chip ${s.transport === k ? 'sel' : ''}" data-tr="${k}">${l}</button>`).join('')}</div>
        <p class="muted">Auto: guna IR telefon jika ada; jika tiada, guna Hub. Pilih "Hub IR" jika peranti jauh dari telefon atau di bilik lain.</p></div>
      <div class="card"><b>Cara bina Hub (≈RM20–35)</b>
        <ol style="padding-left:20px;margin:8px 0">
          <li>Papan <b>ESP32 DevKit</b>, penerima IR <b>VS1838B</b> (atau modul KY-022), LED IR 940nm (atau modul KY-005), wayar jumper.</li>
          <li>Sambung: penerima OUT → GPIO14, VCC → 3V3, GND → GND. LED IR (melalui transistor S8050 + perintang 47–100Ω) → GPIO4.</li>
          <li>Pasang firmware <b>MyRemoteHub.ino</b> (folder <span class="mono">hub/</span> dalam repo) melalui Arduino IDE dengan pustaka <b>IRremoteESP8266</b>.</li>
          <li>Sambung telefon ke WiFi <b>MyRemote-Hub</b> (kata laluan <span class="mono">myremote</span>), buka <span class="mono">192.168.4.1</span>, masukkan WiFi rumah.</li>
          <li>Kembali ke WiFi rumah, tekan <b>Cari automatik</b> di atas.</li>
        </ol></div>`;
    const hs = $('#hs');
    V.querySelectorAll('[data-tr]').forEach(c => c.onclick = () => { s.transport = c.dataset.tr; save(); viewHub(); });
    $('#test').onclick = async () => {
      s.hub = $('#hu').value.trim(); save();
      if (!s.hub) { hs.textContent = 'Alamat Hub dikosongkan.'; return; }
      hs.textContent = 'Menghubungi Hub…';
      const r = await hubJSON('/info', 'GET', null, 4000);
      hs.innerHTML = r.ok === false ? `<span style="color:var(--bad)">✗ ${esc(r.error)}</span>` : `<span style="color:var(--ok)">✓ Disambung: ${esc(r.name)} v${esc(r.version)} · IP ${esc(r.ip)} · isyarat WiFi ${esc(r.rssi)} dBm</span>`;
    };
    $('#find').onclick = async () => {
      hs.textContent = 'Mengimbas rangkaian WiFi (≈10 s)…';
      const r = await findHub();
      if (!r.ok) { hs.innerHTML = `<span style="color:var(--bad)">${esc(r.error)}</span>`; return; }
      if (!r.hubs.length) { hs.innerHTML = `Tiada Hub dijumpai${r.myIp ? ' dalam rangkaian ' + esc(r.myIp.replace(/\.\d+$/, '.x')) : ''}. Pastikan Hub dan telefon pada WiFi yang sama.`; return; }
      $('#hu').value = r.hubs[0]; $('#test').click();
    };
  }

  // ---------- Remote Bluetooth ----------
  let btState = null, btAutoTried = null;
  window.__btEvent = st => {
    btState = st;
    const top = stack[stack.length - 1];
    if (top && top[0] === viewBt) {
      const r = findRemote(top[1][0]);
      if (r && st.state === 'sedia' && r.addr && btAutoTried !== r.addr) { btAutoTried = r.addr; BR.btConnect(r.addr); }
      if (st.state === 'disambung' && r && st.hostAddr && r.addr !== st.hostAddr) { r.addr = st.hostAddr; save(); }
      drawBtStatus(r);
    }
  };
  const BTSTATE = { mula: 'Memulakan…', bt_off: 'Bluetooth dimatikan', sedia: 'Sedia — belum disambung', menyambung: 'Menyambung…', disambung: 'Disambung', terputus: 'Terputus', tidak_berdaftar: 'Tidak berdaftar', ralat: 'Ralat' };
  function drawBtStatus(r) {
    const el = $('#bts'); if (!el) return;
    const st = btState || { state: BR ? 'mula' : 'demo', devices: [] };
    const conn = st.state === 'disambung';
    el.innerHTML = `<div class="row"><span class="status ${conn ? 'on' : 'off'}">● ${esc(BTSTATE[st.state] || (BR ? st.state : 'Mod demo (pelayar)'))}</span><span class="grow"></span>${conn ? `<button class="btn sm" id="btdc">Putus</button>` : ''}</div>
      ${conn ? `<div class="muted" style="margin-top:6px">Peranti: <b>${esc(st.host)}</b></div>` : ''}
      ${st.error ? `<div style="color:var(--bad);margin-top:6px">${esc(st.error)}</div>` : ''}
      ${!conn && BR ? `<div class="hint">Kali pertama: tekan <b>Boleh dijumpai</b>, kemudian pada TV box pergi ke <b>Tetapan → Alat kawalan & aksesori → Tambah aksesori</b> dan pilih telefon ini. Selepas itu, pilih peranti di senarai di bawah untuk sambung semula.</div>
        <button class="btn block" id="btdisc">📶 Jadikan telefon boleh dijumpai (2 minit)</button>
        <div class="list" style="margin-top:10px">${(st.devices || []).map(d => `<div class="item" data-a="${esc(d.addr)}"><div class="grow"><b>${esc(d.name)}</b><div class="muted mono">${esc(d.addr)}</div></div>${r && r.addr === d.addr ? '<span class="badge">disimpan</span>' : ''}<button class="btn sm pri">Sambung</button></div>`).join('') || '<div class="item muted">Tiada peranti berpasangan.</div>'}</div>` : ''}`;
    const dc = $('#btdc'); if (dc) dc.onclick = () => BR.btDisconnect();
    const ds = $('#btdisc'); if (ds) ds.onclick = () => BR.btDiscoverable();
    el.querySelectorAll('[data-a]').forEach(it => it.onclick = () => { r.addr = it.dataset.a; save(); BR.btConnect(r.addr); });
  }
  const BTK = { // [jenis, kod]: k = papan kekunci, c = consumer control
    power: ['c', 0x30], home: ['c', 0x223], back: ['c', 0x224], menu: ['c', 0x40],
    up: ['k', 0x52], down: ['k', 0x51], left: ['k', 0x50], right: ['k', 0x4F], ok: ['k', 0x28],
    vol_up: ['c', 0xE9], vol_dn: ['c', 0xEA], mute: ['c', 0xE2], play: ['c', 0xCD], rew: ['c', 0xB4], ff: ['c', 0xB3],
    ch_up: ['c', 0x9C], ch_dn: ['c', 0x9D], search: ['c', 0x221],
  };
  function btPress(k, el) {
    const m = BTK[k] || (/^n\d$/.test(k) ? ['k', k === 'n0' ? 0x27 : 0x1E + (+k[1] - 1)] : null);
    if (!m) return;
    vibrate(); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 180); }
    if (!BR) { toast(`Demo: Bluetooth ${m[0] === 'k' ? 'kekunci' : 'media'} 0x${m[1].toString(16)}`); return; }
    const ok = m[0] === 'k' ? BR.btKey(m[1], 0) : BR.btConsumer(m[1]);
    if (!ok) toast('Belum disambung ke peranti Bluetooth');
  }
  function viewBt(id) {
    const r = findRemote(id); if (!r) return home();
    setTitle(r.name);
    menuFn = () => options(r.name, [
      { label: '✏️ Namakan semula', fn: () => ask('Nama', r.name, v => { r.name = v; save(); rerender(); }) },
      { label: '🗑 Padam remote ini', danger: true, fn: () => confirmBox('Padam?', `"${r.name}" akan dipadam.`, 'Padam', () => { store.remotes = store.remotes.filter(x => x !== r); save(); home(); }) },
    ]);
    const K = (k, lab, cls) => `<button class="key ${cls || ''}" data-bk="${k}">${lab}</button>`;
    V.innerHTML = `<div class="card" id="bts"></div>
      <div class="remote">
        <div class="keys">${K('power', '<span class="i">⏻</span><span>Kuasa</span>', 'power')}${K('home', '<span class="i">⌂</span><span>Utama</span>')}${K('back', '<span class="i">↩</span><span>Kembali</span>')}</div>
        <div class="dpad"><span></span>${K('up', '▲')}<span></span>${K('left', '◀')}${K('ok', 'OK', 'ok')}${K('right', '▶')}<span></span>${K('down', '▼')}<span></span></div>
        <div class="keys">${K('vol_up', '<span class="i">🔊</span><span>Vol +</span>')}${K('mute', '<span class="i">🔇</span><span>Senyap</span>')}${K('ch_up', '<span>Ch +</span>')}${K('vol_dn', '<span class="i">🔉</span><span>Vol −</span>')}${K('menu', '<span class="i">☰</span><span>Menu</span>')}${K('ch_dn', '<span>Ch −</span>')}</div>
        <div class="keys">${K('rew', '⏪')}${K('play', '⏯')}${K('ff', '⏩')}</div>
        <div class="sect"><h3>Nombor</h3><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => K('n' + n, n)).join('')}<span></span>${K('n0', '0')}<span></span></div></div>
        <div class="card"><b>Taip teks</b> <span class="muted">(untuk carian / log masuk)</span><div class="row" style="margin-top:8px"><input type="text" id="btt" placeholder="Taip di sini…"><button class="btn pri" id="bttx">Hantar</button></div></div>
      </div>`;
    V.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => btPress(b.dataset.bk, b));
    $('#bttx').onclick = () => { const t = $('#btt').value; if (!t) return; if (BR) BR.btText(t); else toast('Demo: taip "' + t + '"'); $('#btt').value = ''; };
    btAutoTried = null;
    drawBtStatus(r);
    if (BR) { try { btState = JSON.parse(BR.btStatus()); } catch (e) { } drawBtStatus(r); BR.btInit(); }
  }

  // ---------- Skrin selamat datang & imbas keupayaan ----------
  function scanCaps() {
    return new Promise(res => {
      if (BR && BR.capabilities) { const id = 'c' + (++hseq); pend[id] = res; BR.capabilities(id); }
      else setTimeout(() => res({ ok: true, demo: true, model: 'Pelayar web', android: '-', ir: false, bt: false, btHid: false, wifi: true }), 600);
    });
  }
  function showWelcome(again) {
    const el = document.createElement('div'); el.className = 'welcome'; el.id = 'welcome';
    el.innerHTML = `<div class="wl-in">
      <div class="wl-logo"><svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
        <path class="wv w3" d="M30 38 q30 -26 60 0" /><path class="wv w2" d="M40 46 q20 -16 40 0" /><path class="wv w1" d="M49 53 q11 -8 22 0" />
        <rect x="40" y="58" width="40" height="56" rx="10" fill="#fff"/><circle cx="60" cy="70" r="6" fill="#ef4444"/>
        <rect x="47" y="82" width="10" height="7" rx="2" fill="#0f766e"/><rect x="63" y="82" width="10" height="7" rx="2" fill="#0f766e"/>
        <rect x="47" y="94" width="10" height="7" rx="2" fill="#0f766e"/><rect x="63" y="94" width="10" height="7" rx="2" fill="#0f766e"/></svg></div>
      <h1 class="wl-t">My Remote</h1>
      <p class="wl-s">Satu telefon, semua alat kawalan</p>
      <div class="wl-chips"><span>📺 TV</span><span>❄️ Aircond</span><span>🌀 Kipas</span><span>💡 Lampu</span><span>📡 Dekoder</span></div>
      <div class="wl-card"><div class="wl-h" id="wlh">🔎 Mengimbas telefon anda…</div><div id="wlrows"></div><div id="wlsum"></div></div>
      <button class="wl-go" id="wlgo" disabled>Sila tunggu…</button>
      <button class="wl-again" id="wlre" hidden>↻ Imbas semula</button>
    </div>`;
    document.body.appendChild(el);
    const ROWS = [
      ['ir', '📡', 'Pemancar IR (IR blaster)'],
      ['bt', '🎮', 'Remote Bluetooth'],
      ['wifi', '📶', 'WiFi untuk Hub IR'],
    ];
    const rowsEl = el.querySelector('#wlrows');
    rowsEl.innerHTML = ROWS.map(([k, ic, t], i) => `<div class="wl-row" data-k="${k}" style="animation-delay:${0.35 + i * 0.45}s"><span class="wl-ic">${ic}</span><div class="grow"><b>${t}</b><div class="wl-d" hidden></div></div><span class="wl-st"><i class="spin"></i></span></div>`).join('');
    const t0 = Date.now();
    const run = async () => {
      el.querySelector('#wlgo').disabled = true; el.querySelector('#wlgo').textContent = 'Sila tunggu…'; el.querySelector('#wlre').hidden = true;
      el.querySelector('#wlsum').innerHTML = ''; el.querySelector('#wlh').textContent = '🔎 Mengimbas telefon anda…';
      rowsEl.querySelectorAll('.wl-st').forEach(s => s.innerHTML = '<i class="spin"></i>');
      const caps = await scanCaps();
      const wait = Math.max(0, 3000 - (Date.now() - t0));
      await new Promise(r => setTimeout(r, again ? Math.min(wait, 1200) : wait));
      const R = {
        ir: caps.ir ? ['ok', 'Boleh', `Telefon ini boleh kawal TV, aircond, kipas, lampu dan dekoder secara terus. ${caps.irFreq && caps.irFreq !== 'tiada' ? 'Julat: ' + caps.irFreq : ''}`]
          : ['no', 'Tiada', 'Telefon ini tiada IR blaster. Anda masih boleh kawal peranti IR melalui Hub IR (ESP32) pada WiFi rumah.'],
        bt: caps.btHid === true ? ['ok', 'Boleh', 'Telefon ini boleh menjadi remote dan papan kekunci Bluetooth untuk Android TV / TV box.']
          : caps.btHid === null ? ['warn', 'Semak', 'Hidupkan Bluetooth dan imbas semula untuk pastikan sokongan remote Bluetooth.']
            : ['no', 'Tidak', caps.bt ? 'Bluetooth ada, tetapi pengeluar telefon ini tidak membenarkan mod remote Bluetooth (HID).' : 'Telefon ini tiada Bluetooth.'],
        wifi: caps.wifi ? ['ok', 'Sedia', `Disambung ke WiFi${caps.ip ? ' (' + caps.ip + ')' : ''}. Hub IR boleh digunakan bila ada.`]
          : ['warn', 'Tiada WiFi', 'Sambung ke WiFi rumah jika mahu guna Hub IR (rakam remote & kawal dari bilik lain).'],
      };
      const rows = [...rowsEl.querySelectorAll('.wl-row')];
      for (let i = 0; i < rows.length; i++) {
        const k = rows[i].dataset.k, [cls, lab, det] = R[k];
        await new Promise(r => setTimeout(r, 250));
        rows[i].querySelector('.wl-st').innerHTML = `<span class="wl-b ${cls}">${cls === 'ok' ? '✓' : cls === 'no' ? '✗' : '!'} ${lab}</span>`;
        rows[i].querySelector('.wl-d').textContent = det;
        rows[i].onclick = () => { const d = rows[i].querySelector('.wl-d'); d.hidden = !d.hidden; };
        if (cls !== 'ok' || i === 0) rows[i].querySelector('.wl-d').hidden = false;
      }
      const n = ['ir', 'bt', 'wifi'].filter(k => R[k][0] === 'ok').length;
      el.querySelector('#wlh').innerHTML = `${caps.demo ? '🧪 Mod demo' : '✅ Imbasan selesai'} <span class="muted" style="color:#ffffffb0;font-weight:400">· ${esc(caps.model || '')}${caps.android && caps.android !== '-' ? ' · Android ' + esc(caps.android) : ''}</span>`;
      const tip = caps.ir ? '👉 Tekan <b>＋ Tambah alat</b>, pilih jenis peranti dan jenama, kemudian uji isyarat.'
        : caps.btHid === true ? '👉 Untuk TV box / Android TV, pilih <b>Remote Bluetooth</b>. Untuk aircond & TV biasa, anda perlukan <b>Hub IR</b>.'
          : '👉 Untuk kawal peranti IR, sediakan <b>Hub IR</b> (ESP32) — panduan ada di menu ⋮ → Hub IR.';
      el.querySelector('#wlsum').innerHTML = `<div class="wl-sum"><div class="wl-score">${n}/3 fungsi tersedia</div>${tip}<div class="wl-hint">Tekan setiap baris untuk butiran.</div></div>`;
      store.caps = { ir: caps.ir, btHid: caps.btHid, wifi: caps.wifi, at: Date.now() };
      const go = el.querySelector('#wlgo'); go.disabled = false; go.textContent = again ? 'Tutup' : 'Mula guna →';
      el.querySelector('#wlre').hidden = false;
      vibrate();
    };
    el.querySelector('#wlgo').onclick = () => { store.onboarded = true; save(); el.classList.add('out'); setTimeout(() => { el.remove(); rerender(); }, 350); };
    el.querySelector('#wlre').onclick = run;
    run();
  }
  window.__welcomeOpen = () => !!document.getElementById('welcome');

  // ---------- Sandaran ----------
  function viewBackup() {
    setTitle('Sandaran & pulih'); menuFn = null;
    const data = JSON.stringify({ app: 'MyRemote', v: 1, remotes: store.remotes });
    V.innerHTML = `<div class="card"><b>Eksport</b><p class="muted">Simpan teks ini (contohnya hantar ke WhatsApp sendiri) sebelum pasang semula app atau tukar telefon.</p>
      <div class="row"><button class="btn pri grow" id="share">📤 Kongsi</button><button class="btn grow" id="copy">📋 Salin</button></div></div>
      <div class="card"><b>Import</b><p class="muted">Tampal teks sandaran di bawah. Alat kawalan akan ditambah (yang sedia ada tidak dipadam).</p>
      <textarea id="imp" placeholder='{"app":"MyRemote",...}'></textarea><button class="btn pri block" id="doimp" style="margin-top:10px">Import</button></div>`;
    $('#share').onclick = () => { if (BR && BR.share) BR.share(data, 'Sandaran My Remote'); else if (navigator.share) navigator.share({ text: data }).catch(() => { }); else copy(); };
    const copy = () => { (navigator.clipboard ? navigator.clipboard.writeText(data) : Promise.reject()).then(() => toast('Disalin')).catch(() => { BR && BR.copy ? (BR.copy(data), toast('Disalin')) : toast('Tidak dapat salin'); }); };
    $('#copy').onclick = copy;
    $('#doimp').onclick = () => {
      try {
        const j = JSON.parse($('#imp').value); if (!j.remotes || !Array.isArray(j.remotes)) throw new Error();
        let n = 0; for (const r of j.remotes) { if (!r.buttons) continue; r.id = uid(); store.remotes.push(r); n++; }
        save(); toast(`${n} alat diimport ✓`); home();
      } catch (e) { toast('Teks sandaran tidak sah'); }
    };
  }

  function viewSettings() {
    setTitle('Tetapan'); menuFn = null;
    const s = store.settings;
    V.innerHTML = `<div class="card">
      <label class="f" style="margin-top:0">Ulang hantar setiap tekan</label>
      <div class="chips">${[1, 2, 3].map(n => `<button class="chip ${s.repeat === n ? 'sel' : ''}" data-r="${n}">${n}×</button>`).join('')}</div>
      <p class="muted">Naikkan jika peranti kadang-kadang tidak menerima isyarat.</p>
      <label class="f">Selang auto-imbas</label>
      <div class="chips">${[1500, 2500, 4000].map(n => `<button class="chip ${s.autoMs === n ? 'sel' : ''}" data-a="${n}">${n / 1000} s</button>`).join('')}</div>
      <label class="row" style="margin-top:16px"><input type="checkbox" id="hap" ${s.haptic ? 'checked' : ''}> Getaran bila tekan butang</label></div>`;
    V.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { s.repeat = +b.dataset.r; save(); viewSettings(); });
    V.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { s.autoMs = +b.dataset.a; save(); viewSettings(); });
    $('#hap').onchange = e => { s.haptic = e.target.checked; save(); };
  }

  async function viewAbout() {
    setTitle('Tentang'); menuFn = null;
    let ranges = '-'; try { ranges = BR ? BR.getCarrierFrequencies() : '-'; } catch (e) { }
    const idx = await loadIndex().catch(() => null);
    V.innerHTML = `<div class="card"><b>My Remote</b> ${BR && BR.appVersion ? 'v' + esc(BR.appVersion()) : ''}
      <p class="muted">Alat kawalan jauh inframerah untuk telefon Android yang ada pemancar IR (IR blaster).</p>
      <p>Pemancar IR: <b>${hasIR() ? 'Ada' : 'Tiada'}</b><br><span class="muted mono">Julat frekuensi: ${esc(ranges)}</span></p>
      <p class="muted">Pangkalan data: ${idx ? esc(idx.source) + ', ' + idx.categories.length + ' jenis peranti, dijana ' + esc(idx.generated) : '-'}. Kod disumbang komuniti dan tidak dijamin untuk setiap model.</p></div>`;
  }

  // Mula
  go(viewHome);
  if (!store.onboarded) showWelcome(false);
})();
