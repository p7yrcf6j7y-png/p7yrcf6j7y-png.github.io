/* Navi – Oberfläche, Karte und Zielführung */
(function () {
  'use strict';
  const C = window.NaviCore;
  if (!window.L || !C) {
    document.body.insertAdjacentHTML('beforeend', '<div class="fatal">Die Karte konnte nicht geladen werden. Bitte Internetverbindung prüfen und die Seite neu laden.</div>');
    return;
  }
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hhmm = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const store = {
    get(k, d) { try { const v = localStorage.getItem('navi.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('navi.' + k, JSON.stringify(v)); } catch (e) { /* privat */ } }
  };

  /* ---------- Einstellungen & Zustand ---------- */
  const S = {
    voice: store.get('voice', true), theme: store.get('theme', 'auto'), cam: store.get('cam', 'off'),
    key: store.get('key', ''), traffic: store.get('traffic', true)
  };
  const fav = store.get('fav', {});
  let recent = store.get('recent', []);
  const SIMX = 2;

  let pos = null, follow = true, mode = 'idle', dest = null;
  let routes = [], sel = 0, nav = null;
  let watchId = null, simTimer = null, trafTimer = null, wl = null;
  let slVal = null, slLast = null, slT = 0, slBusy = false;
  let rot = 0, firstFix = true;

  /* ---------- Symbole ---------- */
  const IC = {
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M4 11.5L12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/></svg>',
    work: '<svg viewBox="0 0 24 24"><rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 13h17"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
    vol: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
    end: '<svg viewBox="0 0 42 42" width="40" height="40"><path d="M9 31L31 9M12.5 34L34 12.5M6 27.5L27.5 6" stroke="#444" stroke-width="2.2" stroke-linecap="round"/></svg>'
  };
  const mk = (html, w, h, ax, ay, cls) => L.divIcon({ className: cls || 'poi', html, iconSize: [w, h], iconAnchor: [ax, ay] });
  const destIcon = mk('<svg viewBox="0 0 36 46" width="36" height="46"><path d="M18 45s15-13.3 15-26A15 15 0 0 0 3 19c0 12.7 15 26 15 26z" fill="#3ec7ff" stroke="#fff" stroke-width="2.5"/><circle cx="18" cy="18.5" r="5.5" fill="#fff"/></svg>', 36, 46, 18, 45, 'poi pin-ic');
  const camIcon = mk('<svg viewBox="0 0 26 26" width="24" height="24"><rect x="1.5" y="1.5" width="23" height="23" rx="7" fill="#ff4f5e" stroke="#fff" stroke-width="2"/><rect x="5.5" y="9" width="11" height="8" rx="1.5" fill="#fff"/><path d="M16.5 11.5l4-2v7l-4-2z" fill="#fff"/></svg>', 24, 24, 12, 12);
  const warnIcon = mk('<svg viewBox="0 0 28 26" width="28" height="26"><path d="M14 2L26.5 24h-25z" fill="#ffb21e" stroke="#1b1300" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 9.5v7" stroke="#1b1300" stroke-width="2.4" stroke-linecap="round"/><circle cx="14" cy="20" r="1.4" fill="#1b1300"/></svg>', 28, 26, 14, 13);
  const closeIcon = mk('<svg viewBox="0 0 26 26" width="26" height="26"><circle cx="13" cy="13" r="11.5" fill="#ff4f5e" stroke="#fff" stroke-width="2"/><rect x="6.5" y="11" width="13" height="4" rx="1" fill="#fff"/></svg>', 26, 26, 13, 13);
  const posIcon = mk('<div class="pos-rot nohead"><svg viewBox="0 0 44 44" width="44" height="44"><circle cx="22" cy="22" r="20" class="pos-halo"/><path d="M22 7L33 33L22 27L11 33Z" class="pos-arrow"/><circle cx="22" cy="22" r="8" class="pos-dot"/></svg></div>', 44, 44, 22, 22, 'pos-ic');

  function turnSvg(s) {
    const k = C.iconKind(s);
    const st = 'fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"';
    const f = (n) => n.toFixed(1);
    if (k.k === 'arrive') return '<svg viewBox="0 0 48 48"><path d="M24 43s-12-10.6-12-21a12 12 0 0 1 24 0c0 10.4-12 21-12 21z" fill="#fff"/><circle cx="24" cy="22" r="4.6" fill="#1677ff"/></svg>';
    if (k.k === 'uturn') return '<svg viewBox="0 0 48 48"><path d="M31 42V20a8.5 8.5 0 0 0-17 0v11" ' + st + '/><path d="M7.5 25.5L14 34l6.5-8.5" ' + st + '/></svg>';
    if (k.k === 'round') {
      return '<svg viewBox="0 0 48 48"><circle cx="24" cy="19" r="10" ' + st + '/><path d="M24 44V29" ' + st + '/>' +
        (k.exit ? '<text x="24" y="23.6" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" font-family="Manrope,system-ui,sans-serif">' + k.exit + '</text>' : '') + '</svg>';
    }
    const a = k.a * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), jy = 25, L0 = 15;
    const ex = 24 + dx * L0, ey = jy + dy * L0, tx = ex + dx * 3, ty = ey + dy * 3, bx = ex - dx * 6, by = ey - dy * 6, px = -dy, py = dx;
    return '<svg viewBox="0 0 48 48"><path d="M24 44V' + jy + 'L' + f(ex - dx) + ' ' + f(ey - dy) + '" ' + st + '/>' +
      '<path d="M' + f(bx + px * 7) + ' ' + f(by + py * 7) + 'L' + f(tx) + ' ' + f(ty) + 'L' + f(bx - px * 7) + ' ' + f(by - py * 7) + '" ' + st + '/></svg>';
  }

  /* ---------- Karte ---------- */
  const map = L.map('map', { zoomControl: false, renderer: L.canvas({ padding: 0.5, tolerance: 10 }), worldCopyJump: false }).setView([51.16, 10.45], 6);
  map.attributionControl.setPrefix(false);
  map.attributionControl.setPosition('bottomleft');
  const routeLayer = L.layerGroup().addTo(map);
  const poiLayer = L.layerGroup().addTo(map);
  let base = null, trafficLayer = null, destMarker = null, posMarker = null;

  function wantNight() {
    if (S.theme === 'day') return false;
    if (S.theme === 'night') return true;
    const c = pos ? pos.ll : [51.2, 9];
    return !C.isDaylight(c[0], c[1], Date.now());
  }
  function applyBase() {
    const night = wantNight();
    if (base && base._night === night) return;
    if (base) map.removeLayer(base);
    base = L.tileLayer(night ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap-Mitwirkende © CARTO'
    });
    base._night = night;
    base.addTo(map);
    document.documentElement.dataset.map = night ? 'night' : 'day';
  }
  function applyTraffic() {
    if (trafficLayer) { map.removeLayer(trafficLayer); trafficLayer = null; }
    if (S.key && S.traffic) {
      trafficLayer = L.tileLayer('https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=' + encodeURIComponent(S.key), {
        opacity: 0.8, maxZoom: 20, zIndex: 5, attribution: 'Verkehr © TomTom'
      }).addTo(map);
    }
    $('#fTraffic').classList.toggle('on', !!trafficLayer);
  }

  /* ---------- Netzwerk ---------- */
  async function fetchJSON(url, ms, signal) {
    const ctl = new AbortController();
    let timedOut = false;
    const t = setTimeout(() => { timedOut = true; ctl.abort(); }, ms || 15000);
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error('Dienst antwortet nicht (' + r.status + ')');
      return await r.json();
    } catch (e) {
      if (timedOut) throw new Error('Zeitüberschreitung');
      throw e;
    } finally { clearTimeout(t); }
  }
  async function getOSRM(from, to, alts) {
    const base = 'https://router.project-osrm.org/route/v1/driving/';
    const co = from[1].toFixed(6) + ',' + from[0].toFixed(6) + ';' + to[1].toFixed(6) + ',' + to[0].toFixed(6);
    const brg = pos && pos.heading != null && pos.speed > 2 ? '&bearings=' + Math.round(pos.heading) + ',60;' : '';
    const q = '?steps=true&geometries=geojson&overview=full' + brg;
    const main = fetchJSON(base + co + q + (alts ? '&alternatives=3' : ''), 20000);
    const noMw = alts ? fetchJSON(base + co + q + '&exclude=motorway', 20000).catch(() => null) : Promise.resolve(null);
    const res = await Promise.all([main, noMw]);
    const a = res[0], b = res[1];
    if (!a || a.code !== 'Ok' || !a.routes || !a.routes.length) throw new Error(a && a.message ? a.message : 'Keine Route gefunden');
    const list = a.routes.slice(0, 3);
    if (b && b.code === 'Ok' && b.routes && b.routes[0]) {
      const x = b.routes[0];
      const dup = list.some((r) => Math.abs(r.distance - x.distance) / x.distance < 0.01 && Math.abs(r.duration - x.duration) / x.duration < 0.02);
      if (!dup) { x._noMw = true; list.push(x); }
    }
    return list;
  }
  async function fetchCams(bb) {
    const q = '[out:json][timeout:25];node["highway"="speed_camera"](' + [bb.s, bb.w, bb.n, bb.e].map((v) => v.toFixed(4)).join(',') + ');out;';
    const j = await fetchJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q), 30000);
    return (j.elements || []).filter((e) => e.lat != null).map((e) => ({ id: 'c' + e.id, ll: [e.lat, e.lon], max: C.parseMaxspeed(e.tags && e.tags.maxspeed) }));
  }
  function abItem(w, kind, road) {
    const c = w.coordinate || {};
    const lat = parseFloat(c.lat), lon = parseFloat(c.long != null ? c.long : c.lon);
    if (!isFinite(lat) || !isFinite(lon) || w.future === true) return null;
    const desc = Array.isArray(w.description) ? w.description.filter(Boolean) : [];
    return {
      id: kind + (w.identifier || lat + ',' + lon), kind, road, ll: [lat, lon], title: w.title || road,
      sub: w.subtitle || '', desc: desc.slice(0, 2).join(' · '), delay: parseInt(w.delayTimeValue, 10) || 0
    };
  }
  async function fetchAutobahn(refs) {
    const base = 'https://verkehr.autobahn.de/o/autobahn/';
    const jobs = [];
    refs.forEach((id) => {
      jobs.push(fetchJSON(base + id + '/services/warning', 15000).then((j) => (j.warning || []).map((w) => abItem(w, 'warn', id))));
      jobs.push(fetchJSON(base + id + '/services/closure', 15000).then((j) => (j.closure || []).map((w) => abItem(w, 'closure', id))));
    });
    const res = await Promise.allSettled(jobs);
    if (res.every((r) => r.status === 'rejected')) throw new Error('nicht erreichbar');
    return res.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).filter(Boolean);
  }

  /* ---------- Hilfen ---------- */
  let toastT = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }
  let deVoice = null;
  function pickVoice() {
    try {
      const vs = speechSynthesis.getVoices();
      deVoice = vs.find((v) => /^de[-_]DE/i.test(v.lang) && /Anna|Helena|Markus|Petra|Yannick|Google/i.test(v.name)) || vs.find((v) => /^de/i.test(v.lang)) || null;
    } catch (e) { deVoice = null; }
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(text, prio) {
    if (!S.voice || !('speechSynthesis' in window)) return;
    try {
      if (prio) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'de-DE';
      if (deVoice) u.voice = deVoice;
      u.rate = 1.02;
      speechSynthesis.speak(u);
    } catch (e) { /* keine Sprachausgabe */ }
  }
  async function wakeLock(on) {
    try {
      if (on && 'wakeLock' in navigator) wl = await navigator.wakeLock.request('screen');
      else if (!on && wl) { await wl.release(); wl = null; }
    } catch (e) { /* nicht unterstützt */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && nav) wakeLock(true); });

  function bboxOf(list, pad) {
    let s = 90, w = 180, n = -90, e = -180;
    list.forEach((r) => r.coords.forEach((c) => { if (c[0] < s) s = c[0]; if (c[0] > n) n = c[0]; if (c[1] < w) w = c[1]; if (c[1] > e) e = c[1]; }));
    return { s: s - pad, w: w - pad, n: n + pad, e: e + pad };
  }
  function sidePanel(el) {
    const r = el.getBoundingClientRect();
    return r.left < 40 && r.width < innerWidth * 0.6 && r.top < innerHeight * 0.3;
  }
  function layout() {
    const root = document.documentElement.style;
    const occ = mode === 'preview' ? $('#sheet') : mode === 'nav' ? $('#navbar') : null;
    if (occ && !occ.hidden && !(mode === 'preview' && sidePanel(occ))) {
      root.setProperty('--bpad', Math.max(0, innerHeight - occ.getBoundingClientRect().top) + 'px');
    } else root.setProperty('--bpad', 'env(safe-area-inset-bottom)');
  }
  function setMode(m) {
    mode = m;
    document.body.dataset.mode = m;
    $('#sheet').hidden = m !== 'preview';
    $('#banner').hidden = $('#navbar').hidden = $('#speed').hidden = m !== 'nav';
    if (m !== 'nav') $('#road').hidden = true;
    requestAnimationFrame(layout);
  }
  window.addEventListener('resize', () => { layout(); map.invalidateSize(); });

  /* ---------- Standort ---------- */
  function startGeo() {
    if (!('geolocation' in navigator)) { toast('Dieses Gerät liefert keinen Standort'); return; }
    if (watchId != null || simTimer) return;
    watchId = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }
  function stopGeo() { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  function onPosErr(e) {
    if (e.code === 1) { toast('Standort nicht freigegeben – in den Einstellungen erlauben'); $('#fLocate').classList.add('off'); }
    else if (!pos) toast('Suche GPS-Signal …');
  }
  function onPos(p) {
    const c = p.coords, ll = [c.latitude, c.longitude], t = p.timestamp || Date.now();
    let sp = c.speed != null && c.speed >= 0 && !isNaN(c.speed) ? c.speed : null;
    let hd = c.heading != null && c.heading >= 0 && !isNaN(c.heading) && (sp == null || sp > 1.2) ? c.heading : null;
    if (pos) {
      const d = C.hav(pos.ll, ll), dt = (t - pos.t) / 1000;
      if (sp == null && dt > 0.4) sp = d / dt;
      if (hd == null && d > 3) hd = C.bearing(pos.ll, ll);
      if (hd == null) hd = pos.heading;
    }
    pos = { ll, acc: c.accuracy || 30, speed: sp || 0, heading: hd, t };
    $('#fLocate').classList.remove('off');
    updateMarker();
    if (mode === 'nav' && nav) navTick();
    else if (mode === 'idle' && follow) followView();
    if (firstFix) { firstFix = false; applyBase(); }
  }
  function updateMarker() {
    if (!posMarker) posMarker = L.marker(pos.ll, { icon: posIcon, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
    else posMarker.setLatLng(pos.ll);
    const host = posMarker.getElement && posMarker.getElement();
    const r = host && host.querySelector('.pos-rot');
    if (!r) return;
    if (pos.heading == null) { r.classList.add('nohead'); return; }
    r.classList.remove('nohead');
    const cur = ((rot % 360) + 360) % 360;
    rot += ((pos.heading - cur + 540) % 360) - 180;
    r.style.transform = 'rotate(' + rot.toFixed(1) + 'deg)';
  }
  function followView() {
    if (!pos) return;
    const v = pos.speed || 0;
    const z = mode === 'nav' ? (v < 9 ? 17 : v < 17 ? 16 : v < 27 ? 15 : 14) : Math.max(map.getZoom(), 15);
    const size = map.getSize();
    const offY = mode === 'nav' ? size.y * 0.18 : 0;
    const offX = mode === 'nav' && innerWidth >= 760 && innerWidth > innerHeight ? -190 : 0;
    const pt = map.project(pos.ll, z).subtract([offX, offY]);
    map.setView(map.unproject(pt, z), z, { animate: true, duration: 0.8 });
  }
  map.on('dragstart', () => { follow = false; $('#fLocate').classList.add('hint'); });

  /* ---------- Suche ---------- */
  const q = $('#q'), sugg = $('#sugg');
  let sTimer = null, sAbort = null;
  function photonItem(f) {
    const p = f.properties || {}, cc = f.geometry.coordinates;
    const street = [p.street, p.housenumber].filter(Boolean).join(' ');
    const name = p.name || street || p.city || 'Ort';
    const town = p.city || p.town || p.village || p.district || '';
    let place = [p.postcode, town !== name ? town : ''].filter(Boolean).join(' ');
    if (!place || place === p.postcode) place = [place, p.county || p.state].filter(Boolean).join(' ');
    const sub = [name !== street ? street : '', place, p.country && p.country !== 'Deutschland' ? p.country : ''].filter(Boolean).join(', ');
    return { name, sub, ll: [cc[1], cc[0]] };
  }
  function renderSugg(items, note) {
    sugg.innerHTML = '';
    if (note) sugg.insertAdjacentHTML('beforeend', '<div class="snote">' + esc(note) + '</div>');
    items.forEach((it) => {
      const b = document.createElement('button');
      b.className = 'sitem';
      b.innerHTML = '<span class="si-ic">' + (IC[it.ic] || IC.pin) + '</span><span class="si-t"><b>' + esc(it.label || it.name) + '</b><small>' +
        esc(it.label ? it.name + (it.sub ? ', ' + it.sub : '') : it.sub) + '</small></span>' + (pos ? '<span class="si-d">' + C.fmtDist(C.hav(pos.ll, it.ll)) + '</span>' : '');
      b.addEventListener('click', () => chooseDest({ name: it.name, sub: it.sub, ll: it.ll }));
      sugg.appendChild(b);
    });
    sugg.hidden = !sugg.children.length;
  }
  function showRecents() {
    const items = [];
    if (fav.home) items.push(Object.assign({ ic: 'home', label: 'Zuhause' }, fav.home));
    if (fav.work) items.push(Object.assign({ ic: 'work', label: 'Arbeit' }, fav.work));
    recent.forEach((r) => items.push(Object.assign({ ic: 'clock' }, r)));
    renderSugg(items, items.length ? null : 'Adresse, Ort oder Firma eingeben – oder lange auf die Karte drücken.');
  }
  async function search(v) {
    if (sAbort) sAbort.abort();
    sAbort = new AbortController();
    const c = pos ? pos.ll : [map.getCenter().lat, map.getCenter().lng];
    const url = 'https://photon.komoot.io/api/?q=' + encodeURIComponent(v) + '&lang=de&limit=8&lat=' + c[0].toFixed(4) + '&lon=' + c[1].toFixed(4);
    try {
      const j = await fetchJSON(url, 9000, sAbort.signal);
      const items = (j.features || []).map(photonItem);
      renderSugg(items, items.length ? null : 'Nichts gefunden. Versuch es mit Ort und Straße.');
    } catch (e) {
      if (e.name !== 'AbortError') renderSugg([], 'Suche gerade nicht erreichbar.');
    }
  }
  function closeSearch() {
    q.blur();
    sugg.hidden = true;
    document.body.classList.remove('searching');
  }
  q.addEventListener('input', () => {
    clearTimeout(sTimer);
    const v = q.value.trim();
    $('#qclear').hidden = !v;
    if (v.length < 2) { showRecents(); return; }
    sTimer = setTimeout(() => search(v), 260);
  });
  q.addEventListener('focus', () => { document.body.classList.add('searching'); if (!q.value.trim()) showRecents(); else sugg.hidden = !sugg.children.length; });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const b = sugg.querySelector('button'); if (b) b.click(); }
    if (e.key === 'Escape') closeSearch();
  });
  $('#qclear').addEventListener('click', () => { q.value = ''; $('#qclear').hidden = true; q.focus(); showRecents(); });
  map.on('click', () => { if (document.body.classList.contains('searching')) closeSearch(); });

  function addRecent(it) {
    recent = [{ name: it.name, sub: it.sub, ll: it.ll }].concat(recent.filter((x) => C.hav(x.ll, it.ll) > 30)).slice(0, 8);
    store.set('recent', recent);
  }
  function chooseDest(it) {
    if (nav) return;
    closeSearch();
    q.value = it.name;
    $('#qclear').hidden = false;
    dest = { name: it.name, sub: it.sub || '', ll: it.ll };
    addRecent(dest);
    computeRoutes();
  }

  /* lange auf die Karte drücken = Ziel setzen */
  (function longPress() {
    const c = map.getContainer();
    let t = null, sx = 0, sy = 0, last = 0;
    const cancel = () => { clearTimeout(t); t = null; };
    const fire = (x, y) => {
      if (Date.now() - last < 1200 || mode === 'nav') return;
      last = Date.now();
      const r = c.getBoundingClientRect();
      const ll = map.containerPointToLatLng(L.point(x - r.left, y - r.top));
      const it = { name: 'Markierter Punkt', sub: ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5), ll: [ll.lat, ll.lng] };
      chooseDest(it);
      reverse(it.ll);
    };
    c.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) { cancel(); return; }
      sx = e.clientX; sy = e.clientY;
      cancel();
      t = setTimeout(() => { t = null; fire(sx, sy); }, 650);
    });
    c.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => c.addEventListener(n, cancel));
    map.on('zoomstart', cancel);
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.pointerType !== 'touch') fire(e.clientX, e.clientY); });
  })();
  async function reverse(ll) {
    try {
      const j = await fetchJSON('https://photon.komoot.io/reverse?lat=' + ll[0].toFixed(6) + '&lon=' + ll[1].toFixed(6) + '&lang=de', 8000);
      const f = j.features && j.features[0];
      if (!f || !dest || C.hav(dest.ll, ll) > 1) return;
      const it = photonItem(f);
      dest.name = it.name; dest.sub = it.sub;
      q.value = it.name;
      recent[0] = { name: it.name, sub: it.sub, ll: dest.ll };
      store.set('recent', recent);
      if (mode === 'preview') renderSheet();
    } catch (e) { /* Name bleibt Koordinate */ }
  }

  /* ---------- Routen ---------- */
  function origin() {
    if (pos) return pos.ll;
    const c = map.getCenter();
    toast('Noch kein GPS – Start ist die Kartenmitte');
    return [c.lat, c.lng];
  }
  function labelRoutes(rs) {
    const fast = rs.reduce((a, b) => (b.duration < a.duration ? b : a));
    const short = rs.reduce((a, b) => (b.total < a.total ? b : a));
    rs.forEach((r) => { r.label = r === fast && r === short ? 'Schnellste & kürzeste' : r === fast ? 'Schnellste' : r === short ? 'Kürzeste' : r.noMw ? 'Ohne Autobahn' : 'Alternative'; });
    rs.sort((a, b) => ((b === fast) - (a === fast)) || ((b === short) - (a === short)) || (a.duration - b.duration));
  }
  async function computeRoutes() {
    setMode('preview');
    const from = origin();
    const myDest = dest;
    renderSheet('loading');
    try {
      const raw = await getOSRM(from, dest.ll, true);
      if (dest !== myDest || mode !== 'preview') return;
      routes = raw.map((r, i) => C.buildRoute(r, i));
      labelRoutes(routes);
      sel = 0;
      drawRoutes();
      fitRoutes();
      renderSheet();
      loadExtras(routes);
    } catch (e) {
      if (dest === myDest) renderSheet('error', e.message);
    }
  }
  function drawRoutes() {
    routeLayer.clearLayers();
    routes.forEach((r, i) => {
      if (i === sel) return;
      routeLayer.addLayer(L.polyline(r.coords, { color: '#0d1117', weight: 10, opacity: 0.45, interactive: false }));
      const line = L.polyline(r.coords, { color: '#8a96a6', weight: 6, opacity: 0.9 });
      line.on('click', () => { sel = i; drawRoutes(); drawPois(); renderSheet(); });
      routeLayer.addLayer(line);
    });
    const r = routes[sel];
    if (!r) return;
    routeLayer.addLayer(L.polyline(r.coords, { color: '#06223a', weight: 12, opacity: 0.9, interactive: false }));
    routeLayer.addLayer(L.polyline(r.coords, { color: '#3ec7ff', weight: 7, opacity: 1, interactive: false }));
    if (destMarker) destMarker.setLatLng(dest.ll); else destMarker = L.marker(dest.ll, { icon: destIcon, keyboard: false, interactive: false, zIndexOffset: 500 }).addTo(map);
  }
  function fitRoutes() {
    const b = L.latLngBounds([]);
    routes.forEach((r) => r.coords.forEach((c) => b.extend(c)));
    if (pos) b.extend(pos.ll);
    if (!b.isValid()) return;
    const sh = $('#sheet');
    let tl = [28, 100], br = [28, 28];
    if (sidePanel(sh)) { tl = [sh.getBoundingClientRect().right + 28, 28]; }
    else br = [28, innerHeight - sh.getBoundingClientRect().top + 24];
    map.fitBounds(b, { paddingTopLeft: tl, paddingBottomRight: br, maxZoom: 16 });
  }
  function stillShown(rs) { return rs.every((r) => routes.indexOf(r) > -1 || (nav && nav.r === r)); }
  function loadExtras(rs) {
    fetchCams(bboxOf(rs, 0.01)).then((list) => {
      if (!stillShown(rs)) return;
      rs.forEach((r) => {
        r.cams = list.map((c) => { const n = C.nearest(r, c.ll, 40); return n ? Object.assign({ along: n.along }, c) : null; })
          .filter(Boolean).sort((a, b) => a.along - b.along);
      });
      refreshViews();
    }).catch(() => { rs.forEach((r) => { r.camFail = true; }); refreshViews(); });
    const refs = Array.from(new Set(rs.flatMap((r) => r.refs))).slice(0, 8);
    if (!refs.length) return;
    fetchAutobahn(refs).then((items) => {
      if (!stillShown(rs)) return;
      rs.forEach((r) => applyWarn(r, items));
      refreshViews();
    }).catch(() => { rs.forEach((r) => { r.warnFail = true; }); refreshViews(); });
  }
  function applyWarn(r, items) {
    r.warnFail = false;
    r.warn = items.map((w) => { const n = C.nearest(r, w.ll, 300); return n ? Object.assign({ along: n.along }, w) : null; })
      .filter(Boolean).sort((a, b) => a.along - b.along);
  }
  function refreshViews() { drawPois(); if (mode === 'preview') renderSheet(); }
  function drawPois() {
    poiLayer.clearLayers();
    const r = nav ? nav.r : routes[sel];
    if (!r) return;
    if ((mode === 'preview' || S.cam !== 'off') && r.cams) {
      r.cams.forEach((c) => L.marker(c.ll, { icon: camIcon, interactive: false, keyboard: false }).addTo(poiLayer));
    }
    if (r.warn) {
      r.warn.forEach((w) => {
        const m = L.marker(w.ll, { icon: w.kind === 'closure' ? closeIcon : warnIcon, keyboard: false });
        m.bindPopup('<b>' + esc(w.title) + '</b>' + (w.sub ? '<br>' + esc(w.sub) : '') + (w.desc ? '<br><small>' + esc(w.desc) + '</small>' : ''));
        m.addTo(poiLayer);
      });
    }
  }

  /* ---------- Routenblatt ---------- */
  function routeCard(r, i) {
    const eta = new Date(Date.now() + r.duration * 1000);
    const delay = r.warn ? r.warn.reduce((s, w) => s + (w.delay || 0), 0) : 0;
    let badges = '';
    if (r.warn && r.warn.length) badges += '<i class="b warn">' + r.warn.length + (r.warn.length > 1 ? ' Meldungen' : ' Meldung') + (delay ? ' · +' + delay + ' min' : '') + '</i>';
    else if (r.warn && r.refs.length) badges += '<i class="b ok">Autobahn frei</i>';
    if (r.cams && r.cams.length) badges += '<i class="b cam">' + r.cams.length + ' Blitzer</i>';
    if (r.noMw && r.label !== 'Ohne Autobahn') badges += '<i class="b">ohne Autobahn</i>';
    return '<button class="rc' + (i === sel ? ' on' : '') + '" data-i="' + i + '">' +
      '<span class="rc-l"><span class="tag">' + esc(r.label) + '</span>' +
      '<span class="rc-sub">' + C.fmtDist(r.total) + (r.summary ? ' · über ' + esc(r.summary) : '') + '</span>' +
      (badges ? '<span class="rc-b">' + badges + '</span>' : '') + '</span>' +
      '<span class="rc-r"><b>' + C.fmtDur(r.duration) + '</b><small>an ' + hhmm(eta) + '</small></span></button>';
  }
  function trafficHTML(r) {
    if (!r || !r.refs.length) return '';
    if (r.warnFail) return '<div class="tnote">Autobahn-Meldungen sind gerade nicht abrufbar.</div>';
    if (!r.warn) return '<div class="tnote"><span class="spin sm"></span>Lade Verkehrsmeldungen für ' + esc(r.refs.join(', ')) + ' …</div>';
    if (!r.warn.length) return '<div class="tnote ok">Keine Staus oder Sperrungen auf ' + esc(r.refs.join(', ')) + '.</div>';
    return '<div class="th">Verkehrslage auf der Route</div>' + r.warn.slice(0, 6).map((w) =>
      '<div class="ti ' + w.kind + '"><i>' + (w.kind === 'closure' ? 'Sperrung' : w.delay ? '+' + w.delay + ' min' : 'Meldung') + '</i>' +
      '<span><b>' + esc(w.title) + '</b><small>' + esc(w.sub || w.desc) + '</small></span><em>nach ' + C.fmtDist(w.along) + '</em></div>').join('');
  }
  function renderSheet(state, msg) {
    const sh = $('#sheet');
    const head = '<div class="grab"></div><div class="sh-head"><div class="sh-dest"><b>' + esc(dest ? dest.name : '') + '</b><small>' + esc(dest ? dest.sub : '') + '</small></div>' +
      '<button class="icbtn" id="shClose" aria-label="Schließen">' + IC.x + '</button></div>';
    if (state === 'loading') {
      sh.innerHTML = head + '<div class="loading"><span class="spin"></span>Berechne Routen …</div>';
    } else if (state === 'error') {
      sh.innerHTML = head + '<div class="loading err">Route nicht verfügbar: ' + esc(msg || '') + '</div><div class="sh-actions"><button class="btn ghost" id="retry">Erneut versuchen</button></div>';
    } else {
      const r = routes[sel];
      const keep = sh.querySelector('.sh-body');
      const top = keep ? keep.scrollTop : 0;
      sh.innerHTML = head + '<div class="sh-body"><div class="rlist">' + routes.map(routeCard).join('') + '</div>' +
        '<div class="traffic">' + trafficHTML(r) + (r && r.camFail ? '<div class="tnote">Blitzerdaten gerade nicht abrufbar.</div>' : '') + '</div>' +
        '<div class="favrow"><button class="mini" data-setfav="home">' + IC.home + 'Als Zuhause</button><button class="mini" data-setfav="work">' + IC.work + 'Als Arbeit</button></div></div>' +
        '<div class="sh-actions"><button class="btn primary" id="go">' + IC.play + 'Starten</button><button class="btn ghost" id="sim">Probefahrt</button></div>';
      sh.querySelector('.sh-body').scrollTop = top;
    }
    requestAnimationFrame(layout);
  }
  $('#sheet').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'shClose') { clearPreview(); return; }
    if (t.id === 'retry') { computeRoutes(); return; }
    if (t.id === 'go') { startNav(false); return; }
    if (t.id === 'sim') { startNav(true); return; }
    if (t.dataset.i != null) { sel = +t.dataset.i; drawRoutes(); drawPois(); renderSheet(); return; }
    if (t.dataset.setfav && dest) {
      fav[t.dataset.setfav] = { name: dest.name, sub: dest.sub, ll: dest.ll };
      store.set('fav', fav);
      toast(dest.name + ' als ' + (t.dataset.setfav === 'home' ? 'Zuhause' : 'Arbeit') + ' gespeichert');
    }
  });
  function clearPreview() {
    routes = []; dest = null;
    routeLayer.clearLayers(); poiLayer.clearLayers();
    if (destMarker) { map.removeLayer(destMarker); destMarker = null; }
    q.value = ''; $('#qclear').hidden = true;
    setMode('idle');
  }

  /* ---------- Zielführung ---------- */
  function startNav(sim) {
    const r = routes[sel];
    if (!r) return;
    nav = { r, idx: 0, along: 0, step: -1, done: new Map(), off: 0, lastRe: 0, warned: new Set(), sim: !!sim, arrived: false };
    routes = [r]; sel = 0;
    setMode('nav');
    follow = true;
    drawRoutes(); drawPois();
    $('#nMute').innerHTML = S.voice ? IC.vol : IC.mute;
    $('#bIcon').innerHTML = turnSvg(r.steps[C.nextManeuver(r, 0)] || { type: 'arrive' });
    $('#bDist').textContent = sim ? 'Probefahrt' : 'Los geht’s';
    $('#bText').textContent = pos || sim ? r.steps[C.nextManeuver(r, 0)].text : 'Warte auf GPS-Signal …';
    say((sim ? 'Probefahrt. ' : '') + 'Fahrzeit etwa ' + C.speechDur(r.duration), true);
    wakeLock(true);
    if (sim) startSim(r); else startGeo();
    if (pos && !sim) navTick();
    clearInterval(trafTimer);
    trafTimer = setInterval(refreshTraffic, 300000);
  }
  function stopNav() {
    if (simTimer) { clearInterval(simTimer); simTimer = null; }
    clearInterval(trafTimer);
    wakeLock(false);
    try { speechSynthesis.cancel(); } catch (e) { /* egal */ }
    nav = null; routes = []; dest = null; slVal = null;
    routeLayer.clearLayers(); poiLayer.clearLayers();
    if (destMarker) { map.removeLayer(destMarker); destMarker = null; }
    q.value = ''; $('#qclear').hidden = true;
    setMode('idle');
    follow = true;
    startGeo();
    if (pos) followView();
  }
  function refreshTraffic() {
    const n = nav;
    if (!n || !n.r.refs.length) return;
    fetchAutobahn(n.r.refs).then((items) => { if (nav === n) { applyWarn(n.r, items); drawPois(); } }).catch(() => { /* nächste Runde */ });
  }
  async function reroute() {
    const n = nav;
    n.lastRe = Date.now();
    say('Route wird neu berechnet', true);
    $('#bDist').textContent = 'Neue Route';
    $('#bText').textContent = 'Wird berechnet …';
    try {
      const raw = await getOSRM(pos.ll, dest.ll, false);
      if (nav !== n) return;
      const r = C.buildRoute(raw[0], 0);
      r.label = 'Neu';
      Object.assign(n, { r, idx: 0, along: 0, step: -1, done: new Map(), off: 0 });
      routes = [r]; sel = 0;
      drawRoutes(); drawPois();
      loadExtras([r]);
    } catch (e) {
      toast('Neuberechnung fehlgeschlagen – versuche es gleich erneut');
    }
  }
  function arrive() {
    const n = nav;
    if (!n || n.arrived) return;
    n.arrived = true;
    say('Ziel erreicht', true);
    $('#bIcon').innerHTML = turnSvg({ type: 'arrive' });
    $('#bDist').textContent = 'Angekommen';
    $('#bText').textContent = dest ? dest.name : '';
    $('#bThen').hidden = true; $('#bAlert').hidden = true;
    setTimeout(() => { if (nav === n) stopNav(); }, 6000);
  }
  function navTick() {
    const n = nav;
    if (!n || n.arrived || !pos) return;
    const r = n.r, p = pos.ll;
    const loc = C.locate(r, p, n.idx);
    if (!loc) return;
    const tol = Math.max(40, Math.min(120, (pos.acc || 20) * 1.5));
    if (loc.d > tol) n.off++; else { n.off = 0; n.idx = loc.idx; n.along = loc.along; }
    if (follow) followView();
    if (n.off >= 3) {
      if (!n.sim && Date.now() - n.lastRe > 12000) reroute();
      return;
    }
    const remain = Math.max(0, r.total - n.along);
    if (remain < 25 || C.hav(p, r.coords[r.coords.length - 1]) < 20) { arrive(); return; }
    const si = C.nextManeuver(r, n.along), s = r.steps[si], dist = Math.max(0, s.along - n.along);
    if (!n.done.has(si)) n.done.set(si, new Set());
    n.step = si;
    const ann = C.announcement(s, dist, pos.speed || 0, n.done.get(si));
    if (ann) { n.done.get(si).add(ann.key); say(ann.text, true); }
    if (S.cam === 'voice' && r.cams) {
      for (const c of r.cams) {
        const d = c.along - n.along;
        if (d > 0 && d < 450 && !n.warned.has(c.id)) { n.warned.add(c.id); say('Achtung, Blitzer in ' + C.speechDist(d) + (c.max ? ', ' + c.max + ' Kilometer pro Stunde' : ''), false); }
      }
    }
    if (r.warn) {
      for (const w of r.warn) {
        const d = w.along - n.along;
        if (d > 0 && d < 3000 && !n.warned.has(w.id)) {
          n.warned.add(w.id);
          say((w.kind === 'closure' ? 'Achtung, Sperrung' : w.delay ? 'Achtung, Stau' : 'Achtung, Verkehrsmeldung') + ' in ' + C.speechDist(d), false);
        }
      }
    }
    renderNav(si, dist, remain);
    maybeSpeedLimit();
  }
  function renderNav(si, dist, remain) {
    const n = nav, r = n.r, s = r.steps[si];
    $('#bIcon').innerHTML = turnSvg(s);
    $('#bDist').textContent = C.fmtDist(dist);
    $('#bText').textContent = s.text;
    let then = null;
    for (let j = si + 1; j < r.steps.length; j++) { if (!r.steps[j].silent) { then = r.steps[j]; break; } }
    const showThen = then && then.along - s.along < 250 && s.type !== 'arrive';
    $('#bThen').hidden = !showThen;
    if (showThen) $('#bThen').innerHTML = '<span>Dann</span><span class="tic">' + turnSvg(then) + '</span><span class="tt">' + esc(then.text) + '</span>';
    const secs = r.total ? r.duration * (remain / r.total) : 0;
    $('#nEta').textContent = hhmm(new Date(Date.now() + secs * 1000));
    $('#nTime').textContent = C.fmtDur(secs);
    $('#nDist').textContent = C.fmtDist(remain);
    const cur = r.steps[C.currentStep(r, n.along)];
    const rn = cur ? (cur.name || cur.ref) : '';
    const road = $('#road');
    road.hidden = !rn || innerWidth < 480;
    road.textContent = rn;
    navAlert();
    renderSpeed();
  }
  function navAlert() {
    const n = nav, r = n.r, box = $('#bAlert');
    let txt = '', cls = 'balert';
    if (S.cam !== 'off' && r.cams) {
      const c = r.cams.find((c) => c.along - n.along > 0 && c.along - n.along < 1500);
      if (c) { txt = 'Blitzer in ' + C.fmtDist(c.along - n.along) + (c.max ? ' · ' + c.max + ' km/h' : ''); cls += ' cam'; }
    }
    if (!txt && r.warn) {
      const w = r.warn.find((w) => w.along - n.along > -150 && w.along - n.along < 30000);
      if (w) txt = (w.kind === 'closure' ? 'Sperrung' : w.delay ? 'Stau' : 'Meldung') + ' in ' + C.fmtDist(Math.max(0, w.along - n.along)) + (w.delay ? ' · +' + w.delay + ' min' : '') + ' · ' + w.road;
    }
    box.hidden = !txt;
    box.className = cls;
    box.textContent = txt;
  }

  /* ---------- Geschwindigkeit & Tempolimit ---------- */
  function renderSpeed() {
    const v = pos ? Math.round((pos.speed || 0) * 3.6) : 0;
    $('#sVal').textContent = v;
    const lim = $('#sLimit');
    if (slVal == null) lim.hidden = true;
    else if (slVal === 0) { lim.hidden = false; lim.className = 'slimit none'; lim.innerHTML = IC.end; }
    else { lim.hidden = false; lim.className = 'slimit' + (slVal >= 100 ? ' three' : ''); lim.textContent = slVal; }
    $('.snow').classList.toggle('over', !!slVal && v > slVal + 3);
  }
  async function maybeSpeedLimit() {
    if (!pos || slBusy || !nav) return;
    const now = Date.now();
    if (now - slT < 8000) return;
    if (slLast && C.hav(slLast, pos.ll) < 150 && now - slT < 60000) return;
    slBusy = true; slT = now; slLast = pos.ll;
    try {
      const qq = '[out:json][timeout:8];way(around:20,' + pos.ll[0].toFixed(5) + ',' + pos.ll[1].toFixed(5) + ')["highway"]["maxspeed"];out tags 8;';
      const j = await fetchJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(qq), 10000);
      const ways = (j.elements || []).filter((e) => e.tags);
      const st = nav ? nav.r.steps[C.currentStep(nav.r, nav.along)] : null;
      const nm = st ? st.name : '', rf = st ? (st.ref || '').replace(/\s/g, '') : '';
      let w = ways.find((e) => (nm && e.tags.name === nm) || (rf && (e.tags.ref || '').replace(/\s/g, '').split(';').indexOf(rf.split(';')[0]) > -1));
      if (!w && ways.length === 1) w = ways[0];
      slVal = w ? C.parseMaxspeed(w.tags.maxspeed) : null;
    } catch (e) { /* Anzeige bleibt */ } finally { slBusy = false; renderSpeed(); }
  }

  /* ---------- Probefahrt ---------- */
  function startSim(r) {
    stopGeo();
    let along = 0, last = Date.now();
    const tick = () => {
      const now = Date.now(), dt = Math.min(2, (now - last) / 1000);
      last = now;
      const st = r === (nav && nav.r) ? r.steps[C.currentStep(r, along)] : null;
      if (!nav || nav.r !== r) { clearInterval(simTimer); simTimer = null; return; }
      const v = st && st.dur > 0 ? Math.min(36, Math.max(7, st.dist / st.dur)) : 14;
      along = Math.min(r.total, along + v * dt * SIMX);
      const pt = C.pointAt(r, along), ahead = C.pointAt(r, Math.min(r.total, along + 20));
      onPos({ coords: { latitude: pt[0], longitude: pt[1], accuracy: 5, speed: v, heading: C.hav(pt, ahead) > 1 ? C.bearing(pt, ahead) : null }, timestamp: now });
    };
    simTimer = setInterval(tick, 1000);
    tick();
  }

  /* ---------- Einstellungen ---------- */
  function renderSettings() {
    $('#tVoice').setAttribute('aria-checked', String(S.voice));
    $$('#segTheme button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.theme));
    $$('#segCam button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.cam));
    $('#iKey').value = S.key;
    const row = (k, lbl) => '<div class="fv"><b>' + lbl + '</b><span>' + (fav[k] ? esc(fav[k].name + (fav[k].sub ? ', ' + fav[k].sub : '')) : 'nicht gesetzt') + '</span>' +
      (fav[k] ? '<button class="mini" data-del="' + k + '">Löschen</button>' : '') + '</div>';
    $('#favList').innerHTML = row('home', 'Zuhause') + row('work', 'Arbeit') +
      (recent.length ? '<div class="fv"><b>Verlauf</b><span>' + recent.length + ' Ziele</span><button class="mini" data-del="recent">Leeren</button></div>' : '');
  }
  function openSettings() { renderSettings(); $('#settings').hidden = false; }
  $('#fSettings').addEventListener('click', openSettings);
  $('#sClose').addEventListener('click', () => { $('#settings').hidden = true; });
  $('#settings').addEventListener('click', (e) => {
    if (e.target.id === 'settings') { $('#settings').hidden = true; return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'tVoice') { S.voice = !S.voice; store.set('voice', S.voice); $('#nMute').innerHTML = S.voice ? IC.vol : IC.mute; }
    else if (b.closest('#segTheme')) { S.theme = b.dataset.v; store.set('theme', S.theme); applyBase(); }
    else if (b.closest('#segCam')) { S.cam = b.dataset.v; store.set('cam', S.cam); drawPois(); }
    else if (b.dataset.del) {
      if (b.dataset.del === 'recent') { recent = []; store.set('recent', recent); }
      else { delete fav[b.dataset.del]; store.set('fav', fav); }
    }
    renderSettings();
  });
  $('#iKey').addEventListener('change', () => {
    S.key = $('#iKey').value.trim();
    store.set('key', S.key);
    S.traffic = true; store.set('traffic', true);
    applyTraffic();
    toast(S.key ? 'Live-Verkehr eingeschaltet' : 'Live-Verkehr entfernt');
  });

  /* ---------- Knöpfe ---------- */
  $('#fLocate').addEventListener('click', () => {
    follow = true;
    $('#fLocate').classList.remove('hint');
    if (pos) followView(); else { startGeo(); toast('Suche GPS-Signal …'); }
  });
  $('#fTraffic').addEventListener('click', () => {
    if (!S.key) { openSettings(); setTimeout(() => $('#iKey').focus(), 50); toast('Für farbigen Live-Verkehr einen TomTom-Schlüssel eintragen'); return; }
    S.traffic = !S.traffic; store.set('traffic', S.traffic); applyTraffic();
  });
  $$('#chips .chip').forEach((b) => b.addEventListener('click', () => {
    const f = fav[b.dataset.fav];
    if (f) chooseDest(f);
    else toast('Ziel suchen und im Routenfenster „Als ' + (b.dataset.fav === 'home' ? 'Zuhause' : 'Arbeit') + '“ tippen');
  }));
  $('#nStop').addEventListener('click', stopNav);
  $('#nMute').addEventListener('click', () => {
    S.voice = !S.voice; store.set('voice', S.voice);
    $('#nMute').innerHTML = S.voice ? IC.vol : IC.mute;
    $('#nMute').classList.toggle('muted', !S.voice);
    if (!S.voice) { try { speechSynthesis.cancel(); } catch (e) { /* egal */ } }
  });

  /* ---------- Start ---------- */
  const standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (!store.get('hint', false)) {
    $('#hintText').innerHTML = (standalone ? '' : '<b>Tipp:</b> In Safari auf „Teilen“ → „Zum Home-Bildschirm“ tippen – dann startet Navi im Vollbild wie eine App. ') +
      'Lange auf die Karte drücken setzt ein Ziel. Mit „Probefahrt“ kannst du jede Route vorab abfahren.';
    $('#hint').hidden = false;
    $('#hintOk').addEventListener('click', () => { $('#hint').hidden = true; store.set('hint', true); });
  }
  applyBase();
  applyTraffic();
  setMode('idle');
  setInterval(applyBase, 300000);
  startGeo();
})();
