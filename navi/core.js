/* Navi – Kernlogik ohne Oberfläche (Geometrie, Ansagen, Formatierung) */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NaviCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const R = 6371008.8, RAD = Math.PI / 180, CELL = 0.01;

  /* ---------- Geometrie ---------- */
  function hav(a, b) {
    const dLat = (b[0] - a[0]) * RAD, dLon = (b[1] - a[1]) * RAD;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    const f1 = a[0] * RAD, f2 = b[0] * RAD, dl = (b[1] - a[1]) * RAD;
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  // Punkt p auf Strecke a-b projizieren (lokal eben, Meter)
  function projSeg(p, a, b) {
    const kx = Math.cos(p[0] * RAD) * 111320, ky = 110574;
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky;
    const bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? -(ax * dx + ay * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    return { t, d: Math.sqrt(x * x + y * y) };
  }
  function key(lat, lon) { return Math.floor(lat / CELL) + ':' + Math.floor(lon / CELL); }
  function buildGrid(coords, cum) {
    const g = new Map();
    const add = (k, i) => { let a = g.get(k); if (!a) g.set(k, a = []); if (a[a.length - 1] !== i) a.push(i); };
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i], b = coords[i + 1];
      const n = Math.max(1, Math.ceil((cum[i + 1] - cum[i]) / 300));
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        add(key(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), i);
      }
    }
    return g;
  }
  function alongOf(route, i, t) { return route.cum[i] + t * (route.cum[i + 1] - route.cum[i]); }

  // Nächster Punkt der Route über das Raster (für Blitzer, Meldungen, Fallback)
  function nearest(route, p, maxD) {
    if (route.coords.length < 2) return null;
    const la = Math.floor(p[0] / CELL), lo = Math.floor(p[1] / CELL);
    const span = Math.max(1, Math.ceil((maxD || 0) / 700));
    let best = null;
    const seen = new Set();
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const arr = route.grid.get((la + dy) + ':' + (lo + dx));
        if (!arr) continue;
        for (const i of arr) {
          if (seen.has(i)) continue;
          seen.add(i);
          const r = projSeg(p, route.coords[i], route.coords[i + 1]);
          if (!best || r.d < best.d) best = { idx: i, d: r.d, along: alongOf(route, i, r.t) };
        }
      }
    }
    return best && (maxD == null || best.d <= maxD) ? best : null;
  }

  // Position während der Fahrt auf der Route verorten (Suchfenster ab letzter Position)
  function locate(route, p, hint) {
    const n = route.coords.length - 1;
    if (n < 1) return null;
    const h = hint || 0;
    const from = Math.max(0, h - 30), to = Math.min(n, h + 400);
    let best = null;
    for (let i = from; i < to; i++) {
      const r = projSeg(p, route.coords[i], route.coords[i + 1]);
      if (!best || r.d < best.d) best = { idx: i, d: r.d, t: r.t };
    }
    if (best) best.along = alongOf(route, best.idx, best.t);
    if (!best || best.d > 150) {
      const g = nearest(route, p, 3000);
      if (g && (!best || g.d < best.d)) best = g;
    }
    return best;
  }

  function pointAt(route, along) {
    const c = route.cum, n = c.length;
    if (along <= 0) return route.coords[0].slice();
    if (along >= c[n - 1]) return route.coords[n - 1].slice();
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= along) lo = m; else hi = m; }
    const seg = c[hi] - c[lo], t = seg ? (along - c[lo]) / seg : 0;
    const a = route.coords[lo], b = route.coords[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  /* ---------- Anweisungen (Deutsch) ---------- */
  const DIRW = {
    'uturn': 'Wenden', 'sharp right': 'Scharf rechts abbiegen', 'right': 'Rechts abbiegen',
    'slight right': 'Leicht rechts halten', 'straight': 'Geradeaus weiter', 'slight left': 'Leicht links halten',
    'left': 'Links abbiegen', 'sharp left': 'Scharf links abbiegen'
  };
  function side(mod) { return mod === 'straight' ? 'geradeaus' : /left/.test(mod) ? 'links' : 'rechts'; }
  function roadName(s) {
    const r = (s.ref || '').split(';')[0].trim(), n = (s.name || '').trim();
    if (n && r && n.indexOf(r) === -1) return n + ' (' + r + ')';
    return n || r;
  }
  function destTxt(s) {
    if (!s.dest) return '';
    let d = s.dest;
    const i = d.indexOf(':');
    if (i > -1) d = d.slice(i + 1);
    return d.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(', ');
  }
  function instruction(s) {
    const rd = roadName(s), onto = rd ? ' auf ' + rd : '', dt = destTxt(s), rich = dt ? ', Richtung ' + dt : '';
    const mod = s.mod || 'straight';
    switch (s.type) {
      case 'depart': return rd ? 'Losfahren auf ' + rd : 'Losfahren';
      case 'arrive': return /left/.test(mod) ? 'Ziel liegt links' : /right/.test(mod) ? 'Ziel liegt rechts' : 'Ziel';
      case 'roundabout':
      case 'rotary': return s.exit ? 'Im Kreisverkehr die ' + s.exit + '. Ausfahrt nehmen' + (rd ? ', ' + rd : '') : 'In den Kreisverkehr fahren' + onto;
      case 'roundabout turn': return 'Im Kreisverkehr ' + side(mod) + onto;
      case 'exit roundabout':
      case 'exit rotary': return 'Kreisverkehr verlassen' + onto;
      case 'on ramp': return 'Auffahren' + onto + rich;
      case 'off ramp': {
        const ex = (s.exits || '').split(';')[0].trim();
        return (/left/.test(mod) ? 'Links die ' : '') + 'Ausfahrt' + (ex ? ' ' + ex : '') + ' nehmen' + rich;
      }
      case 'fork': return 'An der Gabelung ' + side(mod) + ' halten' + onto + rich;
      case 'merge': return 'Einfädeln' + onto;
      case 'end of road': return 'Am Straßenende ' + side(mod) + ' abbiegen' + onto;
      case 'new name': return 'Weiter' + onto;
      case 'continue': return (mod === 'straight' ? 'Geradeaus weiter' : (DIRW[mod] || 'Weiter')) + onto;
      default: return (DIRW[mod] || 'Weiter') + onto;
    }
  }
  function isSilent(s) {
    return s.type === 'depart' || s.type === 'new name' || s.type === 'notification' || s.type === 'use lane' ||
      s.type === 'exit roundabout' || s.type === 'exit rotary' ||
      (s.type === 'continue' && (!s.mod || s.mod === 'straight'));
  }
  const ANG = { 'uturn': 180, 'sharp right': 135, 'right': 90, 'slight right': 40, 'straight': 0, 'slight left': -40, 'left': -90, 'sharp left': -135 };
  function iconKind(s) {
    if (s.type === 'arrive') return { k: 'arrive' };
    if (s.type === 'roundabout' || s.type === 'rotary' || s.type === 'roundabout turn') return { k: 'round', exit: s.exit };
    if (s.mod === 'uturn') return { k: 'uturn' };
    let a = ANG[s.mod] != null ? ANG[s.mod] : 0;
    if ((s.type === 'off ramp' || s.type === 'fork' || s.type === 'on ramp' || s.type === 'merge') && Math.abs(a) > 45) a = Math.sign(a) * 40;
    if (s.type === 'off ramp' && !s.mod) a = 40;
    return { k: 'arrow', a };
  }

  /* ---------- Route aus OSRM-Antwort aufbauen ---------- */
  function autobahnRefs(steps) {
    const set = new Set();
    steps.forEach((s) => {
      const m = (s.ref + ' ' + s.name).match(/\bA\s?\d{1,3}\b/g);
      if (m) m.forEach((x) => set.add(x.replace(/\s/g, '')));
    });
    return Array.from(set);
  }
  function buildRoute(osrm, id) {
    const coords = osrm.geometry.coordinates.map((c) => [c[1], c[0]]);
    const cum = new Float64Array(coords.length);
    for (let k = 1; k < coords.length; k++) cum[k] = cum[k - 1] + hav(coords[k - 1], coords[k]);
    const total = coords.length ? cum[coords.length - 1] : 0;
    const scale = osrm.distance > 0 ? total / osrm.distance : 1;
    const steps = [];
    let acc = 0;
    (osrm.legs || []).forEach((leg) => (leg.steps || []).forEach((s) => {
      const m = s.maneuver || {};
      steps.push({
        type: m.type || 'turn', mod: m.modifier || '', exit: m.exit,
        loc: m.location ? [m.location[1], m.location[0]] : null,
        name: s.name || '', ref: s.ref || '', dest: s.destinations || '', exits: s.exits || '',
        dist: s.distance || 0, dur: s.duration || 0, along: acc * scale
      });
      acc += s.distance || 0;
    }));
    steps.forEach((s) => { s.text = instruction(s); s.silent = isSilent(s); });
    const route = {
      id, coords, cum, total, duration: osrm.duration || 0, distance: osrm.distance || 0, steps,
      summary: (osrm.legs && osrm.legs[0] && osrm.legs[0].summary) || '', noMw: !!osrm._noMw
    };
    route.grid = buildGrid(coords, cum);
    route.refs = autobahnRefs(steps);
    return route;
  }

  function nextManeuver(route, along) {
    for (let i = 1; i < route.steps.length; i++) {
      const s = route.steps[i];
      if (s.along > along + 2 && !s.silent) return i;
    }
    return route.steps.length - 1;
  }
  function currentStep(route, along) {
    let k = 0;
    for (let i = 0; i < route.steps.length; i++) if (route.steps[i].along <= along + 1) k = i;
    return k;
  }

  /* ---------- Formatierung ---------- */
  function fmtDist(m) {
    if (!isFinite(m)) return '–';
    m = Math.max(0, m);
    if (m < 1000) return (m < 300 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50) + ' m';
    if (m < 9950) return (m / 1000).toFixed(1).replace('.', ',') + ' km';
    return Math.round(m / 1000) + ' km';
  }
  function fmtDur(s) {
    const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60), mm = m % 60;
    return h ? h + ' h ' + String(mm).padStart(2, '0') + ' min' : mm + ' min';
  }
  function speechDist(d) {
    if (d >= 950) {
      const km = Math.round(d / 100) / 10;
      return km === 1 ? 'einem Kilometer' : String(km).replace('.', ',') + ' Kilometern';
    }
    const m = d < 300 ? Math.round(d / 10) * 10 : Math.round(d / 50) * 50;
    return Math.max(10, m) + ' Metern';
  }
  function speechDur(s) {
    const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60), mm = m % 60;
    if (!h) return mm + (mm === 1 ? ' Minute' : ' Minuten');
    return h + (h === 1 ? ' Stunde' : ' Stunden') + (mm ? ' ' + mm + (mm === 1 ? ' Minute' : ' Minuten') : '');
  }

  /* ---------- Ansagen ---------- */
  function tiers(v) { return v > 22 ? [2000, 800, 300] : v > 12 ? [800, 300] : [400, 120]; }
  // liefert {key, text} für die fällige Ansage oder null
  function announcement(step, dist, v, done) {
    const arrive = step.type === 'arrive';
    const nowD = Math.max(25, (v || 0) * 4);
    if (dist <= nowD) {
      if (done.has('now')) return null;
      return { key: 'now', text: arrive ? 'Ziel erreicht' + (/rechts|links/.test(step.text) ? '. Es liegt ' + (/links/.test(step.text) ? 'links' : 'rechts') : '') : 'Jetzt ' + step.text };
    }
    const ts = tiers(v || 0);
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (dist <= t && dist > Math.min(t * 0.55, t - 60) && !done.has(t)) {
        return { key: t, text: arrive ? 'Ziel in ' + speechDist(dist) : 'In ' + speechDist(dist) + ' ' + step.text };
      }
    }
    return null;
  }

  /* ---------- Tempolimit (OSM) ---------- */
  function parseMaxspeed(v) {
    if (v == null) return null;
    v = String(v).trim();
    const map = { 'DE:urban': 50, 'DE:rural': 100, 'DE:living_street': 7, 'DE:bicycle_road': 30, 'DE:zone30': 30, 'DE:zone:30': 30, 'walk': 7, 'none': 0, 'DE:motorway': 0, 'AT:urban': 50, 'AT:rural': 100, 'AT:motorway': 130, 'NL:urban': 50, 'NL:rural': 80 };
    if (Object.prototype.hasOwnProperty.call(map, v)) return map[v];
    const m = v.match(/^(\d+)(\s*mph)?/);
    if (!m) return null;
    return m[2] ? Math.round(+m[1] * 1.609) : +m[1];
  }

  /* ---------- Sonnenstand für Tag/Nacht-Karte ---------- */
  function isDaylight(lat, lon, t) {
    const jd = t / 864e5 + 2440587.5, n = Math.round(jd - 2451545.0 + 0.0008);
    const Js = n - lon / 360, M = (357.5291 + 0.98560028 * Js) % 360;
    const Cc = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
    const lam = (M + Cc + 180 + 102.9372) % 360;
    const Jt = 2451545.0 + Js + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * lam * RAD);
    const sd = Math.sin(lam * RAD) * Math.sin(23.4397 * RAD), cd = Math.cos(Math.asin(sd));
    const cw = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sd) / (Math.cos(lat * RAD) * cd);
    if (cw <= -1) return true;
    if (cw >= 1) return false;
    const w = Math.acos(cw) / RAD;
    const rise = (Jt - w / 360 - 2440587.5) * 864e5, set = (Jt + w / 360 - 2440587.5) * 864e5;
    return t > rise && t < set;
  }

  return {
    hav, bearing, projSeg, nearest, locate, pointAt, buildRoute, nextManeuver, currentStep,
    instruction, isSilent, iconKind, fmtDist, fmtDur, speechDist, speechDur, announcement,
    parseMaxspeed, isDaylight, autobahnRefs
  };
});
