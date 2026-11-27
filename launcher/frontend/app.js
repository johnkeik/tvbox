// tvbox μενού: χωρική πλοήγηση με βελάκια, Enter, Esc/Back.
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const api = async (path, body) => {
  const opt = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  };
  const r = await fetch('/api/' + path, opt);
  return r.json();
};

function toast(msg, ms = 2500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------------------------------------------------------- ώρα
// Για δοκιμές: ?t=2026-11-28T16:45 (ώρα) και ?cloud=80 (συννεφιά %).
const params = new URLSearchParams(location.search);
const timeOffset = params.has('t') ? new Date(params.get('t')) - Date.now() : 0;
const now = () => new Date(Date.now() + timeOffset);

function tick() {
  const d = now();
  const time = d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const date = d.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
  $$('[data-clock]').forEach(el => { if (el.textContent !== time) el.textContent = time; });
  $$('[data-date]').forEach(el => { if (el.textContent !== date) el.textContent = date; });
}
tick();
setInterval(tick, 1000);

// ---------------------------------------------------------------- ουρανός
// Τα χρώματα του φόντου ακολουθούν το ύψος του ήλιου πάνω από τη Θεσσαλονίκη
// (υπολογίζεται τοπικά, δεν χρειάζεται δίκτυο) και τη συννεφιά του καιρού.
const PLACE = { lat: 40.6403, lon: 22.9439 };

function sunPosition(date, lat, lon) {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86400000 - 10957.5;            // μέρες από J2000
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  const la = lat * rad;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { el: el / rad, az: ((az / rad) + 360) % 360 };
}

// Στάσεις ανά ύψος ήλιου (μοίρες): ουρανός (πάνω/μέση/ορίζοντας), νερό, βουνά, ήλιος.
const SKY = [   // γήινοι τόνοι: καρυδί τη νύχτα, πηλός στη δύση, φασκόμηλο/άμμος τη μέρα
  { el: -18, top: '#120e0c', mid: '#1d1714', low: '#2c221c', sea: '#201914', range: '#17110d', far: '#211913', sun: [200, 170, 140], a: 0,   stars: .8, glint: .14 },
  { el: -8,  top: '#1a1414', mid: '#33241f', low: '#5a3d30', sea: '#2a1f19', range: '#1d1510', far: '#2b2019', sun: [220, 140, 100], a: .18, stars: .4, glint: .2 },
  { el: -2,  top: '#2a1f1f', mid: '#5e3f33', low: '#c98a5a', sea: '#3e2c22', range: '#2a1d16', far: '#45322a', sun: [245, 160, 95],  a: .7,  stars: .1, glint: .7 },
  { el: 4,   top: '#3b3330', mid: '#7c6352', low: '#dcb183', sea: '#4a3a2e', range: '#33271f', far: '#5a4839', sun: [250, 195, 135], a: .8,  stars: 0,  glint: .75 },
  { el: 15,  top: '#4f5a58', mid: '#8a8a7c', low: '#cdbf9f', sea: '#4a4236', range: '#3e3a2e', far: '#6b6450', sun: [255, 235, 200], a: .5,  stars: 0,  glint: .5 },
  { el: 40,  top: '#4c5c5c', mid: '#86907f', low: '#c9c2a4', sea: '#474236', range: '#3d3b2f', far: '#6a6650', sun: [255, 245, 220], a: .4,  stars: 0,  glint: .42 },
];

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lerp = (a, b, t) => a + (b - a) * t;
const mixRGB = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const rgb = c => `rgb(${c.map(Math.round).join(',')})`;
// Συννεφιά: αποχρωματισμός προς το γκρι της ίδιας φωτεινότητας + λίγο σκοτείνιασμα.
function overcast(c, k, dark) {
  const y = c[0] * .3 + c[1] * .59 + c[2] * .11;
  return mixRGB(c, [y, y * 1.02, y * 1.08], k).map(v => v * (1 - dark));
}

const sky = { cloud: params.has('cloud') ? +params.get('cloud') : 20, wet: false };

function paintSky() {
  const { el, az } = sunPosition(now(), PLACE.lat, PLACE.lon);
  let i = SKY.findIndex(s => s.el > el);
  if (i === -1) i = SKY.length;
  const A = SKY[Math.max(0, i - 1)], B = SKY[Math.min(SKY.length - 1, i)];
  const t = A === B ? 0 : Math.min(1, Math.max(0, (el - A.el) / (B.el - A.el)));
  const k = Math.min(1, sky.cloud / 100) * .6;
  const dark = (sky.wet ? .18 : 0) + k * .12;
  const css = document.documentElement.style;
  for (const key of ['top', 'mid', 'low', 'sea', 'range', 'far']) {
    const c = overcast(mixRGB(hex(A[key]), hex(B[key]), t), key === 'range' ? k * .5 : k, dark);
    css.setProperty({ top: '--sky-top', mid: '--sky-mid', low: '--sky-low', sea: '--sea-top',
                      range: '--range', far: '--far' }[key], rgb(c));
  }
  const veil = 1 - Math.min(1, sky.cloud / 100) * .75;
  css.setProperty('--sun-color', mixRGB(A.sun, B.sun, t).map(Math.round).join(','));
  css.setProperty('--sun-alpha', (lerp(A.a, B.a, t) * veil).toFixed(3));
  css.setProperty('--stars', (lerp(A.stars, B.stars, t) * (1 - Math.min(1, sky.cloud / 100))).toFixed(3));
  css.setProperty('--glint', (lerp(A.glint, B.glint, t) * (.4 + .6 * veil)).toFixed(3));
  // Κοιτάμε νοτιοδυτικά, προς τον Όλυμπο: ανατολή αριστερά, δύση πίσω από το βουνό.
  css.setProperty('--sun-x', Math.min(92, Math.max(8, 50 + (az - 180) * .32)).toFixed(1) + '%');
  css.setProperty('--sun-y', Math.max(8, 50 - el * .9).toFixed(1) + 'vh');
}

function scatterStars() {
  const box = $('#sky .stars');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 80; n++) {
    const s = document.createElement('i');
    const y = Math.pow(rnd(), 1.4) * 100;   // πυκνότερα ψηλά
    s.style.cssText = `left:${(rnd() * 100).toFixed(2)}%;top:${y.toFixed(2)}%;opacity:${(.35 + rnd() * .6).toFixed(2)}`;
    if (rnd() < .3) { s.className = 'tw'; s.style.animationDelay = `-${(rnd() * 7).toFixed(1)}s`; }
    if (rnd() < .12) s.style.transform = 'scale(1.6)';
    box.appendChild(s);
  }
}
scatterStars();
paintSky();
setInterval(paintSky, 60000);

// ---------------------------------------------------------------- καιρός
const WMO = {
  0: 'Αίθριος', 1: 'Κυρίως αίθριος', 2: 'Λίγα σύννεφα', 3: 'Συννεφιά',
  45: 'Ομίχλη', 48: 'Ομίχλη με πάχνη',
  51: 'Ψιχάλες', 53: 'Ψιχάλες', 55: 'Πυκνές ψιχάλες', 56: 'Παγωμένες ψιχάλες', 57: 'Παγωμένες ψιχάλες',
  61: 'Ασθενής βροχή', 63: 'Βροχή', 65: 'Δυνατή βροχή', 66: 'Παγωμένη βροχή', 67: 'Παγωμένη βροχή',
  71: 'Λίγο χιόνι', 73: 'Χιονόπτωση', 75: 'Πυκνή χιονόπτωση', 77: 'Χιονόνερο',
  80: 'Μπόρες', 81: 'Μπόρες', 82: 'Ισχυρές μπόρες', 85: 'Χιονοπτώσεις', 86: 'Πυκνές χιονοπτώσεις',
  95: 'Καταιγίδα', 96: 'Καταιγίδα με χαλάζι', 99: 'Καταιγίδα με χαλάζι',
};
function wmoKind(c) {
  if (c === 0) return 'clear';
  if (c <= 2) return 'partly';
  if (c === 3) return 'cloud';
  if (c <= 48) return 'fog';
  if (c <= 57) return 'drizzle';
  if (c <= 67 || (c >= 80 && c <= 82)) return 'rain';
  if (c <= 86) return 'snow';
  return 'storm';
}

// Εικονίδια γραμμής, ίδιο πάχος με τα πλακίδια. Ο ήλιος σε ζεστό τόνο.
let maskSeq = 0;
function weatherIcon(code, day) {
  const kind = wmoKind(code);
  const warm = '#ffcf87';
  const cloud = 'M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.1 9.6 4.5 4.5 0 0 0 7 18.5z';
  const rays = (cx, cy, r1, r2, only) => [0, 45, 90, 135, 180, 225, 270, 315]
    .filter(a => !only || only.includes(a)).map(a => {
      const t = a * Math.PI / 180;
      return `M${(cx + Math.cos(t) * r1).toFixed(2)} ${(cy + Math.sin(t) * r1).toFixed(2)}L${(cx + Math.cos(t) * r2).toFixed(2)} ${(cy + Math.sin(t) * r2).toFixed(2)}`;
    }).join('');
  const sun = `<g stroke="${warm}"><circle cx="12" cy="12" r="4.2"/><path d="${rays(12, 12, 6.6, 9)}"/></g>`;
  const moon = `<path stroke="${warm}" d="M19 14.6A7.4 7.4 0 0 1 9.4 5a7.4 7.4 0 1 0 9.6 9.6z"/>`;
  let body;
  if (kind === 'clear') body = day ? sun : moon;
  else if (kind === 'partly') {
    const id = 'wm' + (++maskSeq);
    const peek = day
      ? `<g stroke="${warm}"><circle cx="9" cy="8.5" r="3.2"/><path d="${rays(9, 8.5, 5, 6.8, [135, 180, 225, 270, 315])}"/></g>`
      : `<path stroke="${warm}" d="M13.2 9.6A4.6 4.6 0 0 1 7.2 3.6a4.6 4.6 0 1 0 6 6z"/>`;
    body = `<mask id="${id}"><rect width="24" height="24" fill="#fff"/><path d="${cloud}" transform="translate(2.5 2)" fill="#000" stroke="#000" stroke-width="3"/></mask>
      <g mask="url(#${id})">${peek}</g><path d="${cloud}" transform="translate(2.5 2)"/>`;
  } else {
    const up = `<path d="${cloud}" transform="translate(0 -3.5)"/>`;
    const below = {
      cloud: '', fog: '<path d="M5 18.5h14M7 21.5h10"/>',
      drizzle: '<path d="M8 18.5v.5M12 19.5v.5M16 18.5v.5M10 21.5v.5M14 21.5v.5"/>',
      rain: '<path d="M8.5 17.5l-1.2 3.5M12.5 17.5l-1.2 3.5M16.5 17.5l-1.2 3.5"/>',
      snow: '<path d="M8 18.5v.1M12 20v.1M16 18.5v.1M10 22v.1M14 22v.1" stroke-width="2.4"/>',
      storm: `<path stroke="${warm}" d="M12.5 15.5l-2.5 4h3.5l-2 4"/>`,
    }[kind];
    body = kind === 'cloud' ? `<path d="${cloud}" transform="translate(0 -1.5)"/>` : up + below;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

const deg = v => Math.round(v) + '°';

// Μικρά εικονίδια γραμμής για τα widgets (data-icon="...").
const ICONS = {
  drop: '<path d="M12 3.5c3 3.6 5.5 6.6 5.5 9.8a5.5 5.5 0 0 1-11 0c0-3.2 2.5-6.2 5.5-9.8z"/>',
  wind: '<path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>',
  power: '<path d="M12 3v8M7.1 6.1a7.5 7.5 0 1 0 9.8 0"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 6l2.5-1.5M9.5 19.5 12 18l2.5 1.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  fan: '<circle cx="12" cy="12" r="1.6"/><path d="M12 10.4C11 6 12.5 3 15 3.5s2 4.5-1.4 7.4M13.6 12c4.4-1 7.4.5 6.9 3s-4.5 2-7.4-1.4M12 13.6c1 4.4-.5 7.4-3 6.9s-2-4.5 1.4-7.4M10.4 12C6 13 3 11.5 3.5 9s4.5-2 7.4 1.4"/>',
  prev: '<path d="M6 5v14M19 5.5 9 12l10 6.5z" fill="currentColor"/>',
  next: '<path d="M18 5v14M5 5.5 15 12 5 18.5z" fill="currentColor"/>',
  play: '<path d="M7 4.5v15L19.5 12z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z" fill="currentColor" stroke="none"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
  moon: '<path d="M19 14.6A7.4 7.4 0 0 1 9.4 5a7.4 7.4 0 1 0 9.6 9.6z"/>',
  sunrise: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 4v4M9.5 6 12 3.5 14.5 6M4.6 11.4l1.5 1.1M19.4 11.4l-1.5 1.1"/>',
  sunset: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 3.5v4.5M9.5 5.5 12 8l2.5-2.5M4.6 11.4l1.5 1.1M19.4 11.4l-1.5 1.1"/>',
  flower: '<circle cx="12" cy="12" r="2.4"/><path d="M12 9.6C10.5 6.5 10.8 4 12 3c1.2 1 1.5 3.5 0 6.6M14.4 12c3.1-1.5 5.6-1.2 6.6 0-1 1.2-3.5 1.5-6.6 0M12 14.4c1.5 3.1 1.2 5.6 0 6.6-1.2-1-1.5-3.5 0-6.6M9.6 12C6.5 13.5 4 13.2 3 12c1-1.2 3.5-1.5 6.6 0"/>',
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".8"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
  away: '<path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/><path d="M10 19v-4.5h4V19"/>',
};
const svgIcon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
function paintIcons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    if (el.firstElementChild?.tagName === 'svg') continue;
    el.insertAdjacentHTML('afterbegin', svgIcon(el.dataset.icon));
  }
}
paintIcons();

function greet() {
  const h = now().getHours();
  $('#greet').textContent = h < 5 ? 'Καληνύχτα' : h < 12 ? 'Καλημέρα' : h < 18 ? 'Καλό απόγευμα' : 'Καλησπέρα';
}
greet();
setInterval(greet, 60000);

function renderWeather(w) {
  const c = w.current;
  $('#w-icon').innerHTML = weatherIcon(c.weather_code, c.is_day);
  $('#w-temp').textContent = deg(c.temperature_2m);
  $('#w-desc').textContent = `${WMO[c.weather_code] || ''}, ${w.place || 'Θεσσαλονίκη'}`;
  $('#w-hum').textContent = c.relative_humidity_2m + '%';
  $('#w-wind').textContent = Math.round(c.wind_speed_10m) + ' km/h';
  const d = w.daily;
  const days = $('#w-days');
  days.innerHTML = '';
  for (let i = 0; i < Math.min(4, d.time.length); i++) {
    const name = i === 0 ? 'Σήμερα'
      : new Date(d.time[i] + 'T12:00').toLocaleDateString('el-GR', { weekday: 'short' });
    const li = document.createElement('li');
    li.innerHTML = `<span class="d">${name}</span>${weatherIcon(d.weather_code[i], 1)}
      <span class="t"><b>${deg(d.temperature_2m_max[i])}</b> ${deg(d.temperature_2m_min[i])}</span>`;
    days.appendChild(li);
  }
  const hm = t => t.slice(11, 16);
  $('#sun-times').innerHTML =
    `<span>${svgIcon('sunrise')}Ανατολή <b>${hm(d.sunrise[0])}</b></span>` +
    `<span>${svgIcon('sunset')}Δύση <b>${hm(d.sunset[0])}</b></span>`;

  if (!params.has('cloud')) sky.cloud = c.cloud_cover;
  sky.wet = ['rain', 'drizzle', 'storm', 'snow'].includes(wmoKind(c.weather_code));
  paintSky();
}

// ---------------------------------------------------------------- εορτολόγιο
// Σταθερές γιορτές από data/namedays.json + κινητές με βάση το Ορθόδοξο Πάσχα.
const POPULAR = ['Μαρία', 'Γεώργιος', 'Ιωάννης', 'Κωνσταντίνος', 'Δημήτριος', 'Νικόλαος', 'Παναγιώτης',
  'Βασίλειος', 'Χρήστος', 'Αθανάσιος', 'Μιχαήλ', 'Ευάγγελος', 'Σπυρίδων', 'Αντώνιος', 'Ελένη',
  'Αικατερίνη', 'Βασιλική', 'Σοφία', 'Αγγελος', 'Ανδρέας', 'Στυλιανός', 'Θεόδωρος', 'Παύλος', 'Πέτρος',
  'Αναστάσιος', 'Αναστασία', 'Ειρήνη', 'Δέσποινα', 'Ευαγγελία', 'Γεωργία', 'Δήμητρα', 'Χριστίνα',
  'Παρασκευή', 'Κυριακή', 'Αλέξανδρος', 'Εμμανουήλ', 'Φώτιος', 'Λάζαρος', 'Θωμάς', 'Σταύρος',
  'Γρηγόριος', 'Χαράλαμπος', 'Ηλίας', 'Αννα', 'Μαρίνα', 'Θεοδώρα', 'Ελευθέριος', 'Στέφανος', 'Μάρκος',
  'Λουκάς', 'Ματθαίος', 'Φίλιππος', 'Σωτήριος', 'Γαβριήλ', 'Ραφαήλ', 'Ευστάθιος', 'Ευγενία',
  'Πελαγία', 'Μαργαρίτα', 'Ζωή', 'Αργύριος', 'Σάββας', 'Βαρβάρα', 'Τριαντάφυλλος', 'Κλεοπάτρα'];

function orthodoxEaster(y) {          // Meeus (Ιουλιανό) + 13 μέρες, ισχύει 1900–2099
  const a = y % 4, b = y % 7, c = y % 19;
  const d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const m = Math.floor((d + e + 114) / 31), day = (d + e + 114) % 31 + 1;
  return new Date(y, m - 1, day + 13);
}

// Κινητές εορτές που αξίζει να φαίνονται με το όνομά τους (μέρες από το Πάσχα).
const FEASTS = { '-59': 'Τσικνοπέμπτη', '-48': 'Καθαρά Δευτέρα', '-7': 'Κυριακή των Βαΐων',
  '-3': 'Μεγάλη Πέμπτη', '-2': 'Μεγάλη Παρασκευή', '-1': 'Μεγάλο Σάββατο', 0: 'Πάσχα',
  1: 'Δευτέρα του Πάσχα', 39: 'Ανάληψη', 49: 'Πεντηκοστή', 50: 'Αγίου Πνεύματος' };

let namedays = null;
function namedaysFor(date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const key = `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const easter = orthodoxEaster(day.getFullYear());
  const off = Math.round((day - easter) / 86400000);
  let names = [...(namedays.fixed[key] || [])];
  let feast = '';
  const ez = namedays.easter[String(off)];
  if (ez) names.push(...ez.names);
  feast = FEASTS[off] || '';
  // Γεώργιος/Μάρκος: αν πέφτουν πριν το Πάσχα, γιορτάζονται μετά (Δευτέρα/Τρίτη του Πάσχα).
  for (const [name, [md, after]] of Object.entries(namedays.moving)) {
    const [mm, dd] = md.split('-').map(Number);
    const fixed = new Date(day.getFullYear(), mm - 1, dd);
    const real = fixed < easter ? new Date(easter.getTime() + after * 86400000) : fixed;
    if (real.getTime() === day.getTime()) names.unshift(name);
  }
  names = [...new Set(names)];
  const rank = n => { const i = POPULAR.indexOf(n); return i < 0 ? 999 : i; };
  names.sort((a, b) => rank(a) - rank(b));
  return { names, feast };
}

async function renderNamedays() {
  try {
    if (!namedays) namedays = await (await fetch('data/namedays.json')).json();
  } catch { return; }
  const { names, feast } = namedaysFor(now());
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` +${names.length - 3}` : '';
  $('#nd-label').textContent = feast ? (names.length ? feast + ', γιορτάζουν' : 'Σήμερα') : (names.length ? 'Γιορτάζουν σήμερα' : 'Εορτολόγιο');
  $('#nd-names').textContent = names.length ? shown + more : (feast || 'Καμία γνωστή γιορτή');
}
renderNamedays();
setInterval(renderNamedays, 10 * 60 * 1000);

// ---------------------------------------------------------------- κατάσταση
async function renderStatus() {
  if (document.hidden || !$('#view-home').classList.contains('active')) return;
  let s;
  try { s = await api('status'); } catch { return; }
  $('#st-vol').textContent = s.muted ? 'Σίγαση' : s.volume + '%';
  $('#st-out').textContent = s.output || 'Ήχος';
  const vi = $('#st-vol-icon');
  const icon = s.muted ? 'mute' : 'speaker';
  if (vi.dataset.icon !== icon) { vi.dataset.icon = icon; vi.innerHTML = svgIcon(icon); }
  vi.closest('.stat').classList.toggle('muted-out', s.muted);
  const sig = s.wifi ? s.wifi.signal : 0;
  $('#st-wifi').textContent = s.wifi ? sig + '%' : 'Χωρίς';
  $('#st-ssid').textContent = s.wifi ? s.wifi.ssid : 'WiFi';
  const n = !s.wifi ? 0 : sig > 75 ? 4 : sig > 50 ? 3 : sig > 25 ? 2 : 1;
  $$('#st-wifi-bars i').forEach((b, i) => b.classList.toggle('on', i < n));
  if (s.cpu != null) $('#st-cpu').textContent = s.cpu + '%';
  $('#st-temp').textContent = s.temp != null ? `CPU ${s.temp}°C` : 'CPU';
}
renderStatus();
setInterval(renderStatus, 4000);

// ---------------------------------------------------------------- dummy widgets
// Κλιματιστικό, μουσική, σκηνές: μόνο οπτικά προς το παρόν.
const ac = { temp: 22, min: 16, max: 30 };
function renderAC() {
  const f = (ac.temp - ac.min) / (ac.max - ac.min);
  $('#ac-temp').textContent = ac.temp;
  $('#ac-level').style.strokeDasharray = `${(f * 100).toFixed(1)} 100`;
  const k = $('#ac-knob');
  k.setAttribute('cx', (100 - 80 * Math.cos(Math.PI * f)).toFixed(1));
  k.setAttribute('cy', (110 - 80 * Math.sin(Math.PI * f)).toFixed(1));
}
renderAC();
function acStep(d) {
  ac.temp = Math.min(ac.max, Math.max(ac.min, ac.temp + d));
  renderAC();
}
function toggleMusic() {
  const play = $('#music .play');
  const playing = play.dataset.icon === 'play';
  play.dataset.icon = playing ? 'pause' : 'play';
  play.innerHTML = svgIcon(play.dataset.icon);
}

async function loadWeather() {
  try {
    const r = await fetch('/api/weather');
    if (r.ok) renderWeather(await r.json());
  } catch { /* χωρίς δίκτυο: ο καιρός μένει κρυφός, ο ουρανός δουλεύει */ }
}
loadWeather();
setInterval(loadWeather, 10 * 60 * 1000);

// ---------------------------------------------------------------- κάμερα
// Το backend στέλνει MJPEG (μόνο στο 127.0.0.1). Το διαβάζουμε με fetch και
// ζωγραφίζουμε κάθε καρέ σε canvas, ώστε να ξέρουμε πότε παίζει, πότε κόλλησε,
// και να το σταματάμε όταν το μενού δεν φαίνεται.
const cam = {
  count: 0, n: 1, ctrl: null, lastFrame: 0, retryAt: 0,

  wanted() {
    return this.count > 0 && $('#view-home').classList.contains('active') && !document.hidden &&
      !dialogDone && (document.hasFocus() || params.has('nofocus'));
  },

  sync() {
    if (this.wanted()) {
      if (!this.ctrl && Date.now() >= this.retryAt) this.start();
      else if (this.ctrl && this.lastFrame && Date.now() - this.lastFrame > 6000) this.fail();
    } else if (this.ctrl) {
      this.stop();
    }
  },

  state(text) {
    $('#cam').classList.toggle('playing', !text);
    if (text) $('#cam-state').textContent = text;
  },

  stop() {
    this.ctrl?.abort();
    this.ctrl = null;
    this.lastFrame = 0;
    this.state('Σύνδεση με την κάμερα…');
  },

  fail() {
    this.stop();
    this.state('Η κάμερα δεν απαντά. Νέα προσπάθεια σε λίγα δευτερόλεπτα.');
    this.retryAt = Date.now() + 5000;
  },

  async start() {
    const ctrl = this.ctrl = new AbortController();
    this.state('Σύνδεση με την κάμερα…');
    this.lastFrame = Date.now() + 8000;   // περιθώριο για το πρώτο καρέ
    try {
      const r = await fetch(`/api/cam/${this.n}.mjpg`, { signal: ctrl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      await this.read(r.body.getReader(), ctrl);
      throw new Error('τέλος ροής');
    } catch (e) {
      if (ctrl === this.ctrl) this.fail();
    }
  },

  async read(reader, ctrl) {
    const canvas = $('#cam-canvas');
    const ctx = canvas.getContext('2d');
    const sep = [13, 10, 13, 10];
    let buf = new Uint8Array(0);
    let busy = false;
    const find = (a, start) => {
      outer: for (let i = start; i <= a.length - 4; i++) {
        for (let j = 0; j < 4; j++) if (a[i + j] !== sep[j]) continue outer;
        return i;
      }
      return -1;
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done || ctrl !== this.ctrl) return;
      const next = new Uint8Array(buf.length + value.length);
      next.set(buf); next.set(value, buf.length);
      buf = next;
      for (;;) {
        const he = find(buf, 0);
        if (he < 0) break;
        const head = new TextDecoder().decode(buf.subarray(0, he));
        const m = /content-length:\s*(\d+)/i.exec(head);
        if (!m) { buf = buf.subarray(he + 4); continue; }
        const start = he + 4, end = start + +m[1];
        if (buf.length < end) break;
        const jpg = buf.slice(start, end);
        buf = buf.subarray(end);
        if (busy) continue;   // αν αργεί η αποκωδικοποίηση, πετάμε καρέ (χαμηλή καθυστέρηση)
        busy = true;
        createImageBitmap(new Blob([jpg], { type: 'image/jpeg' })).then(bmp => {
          if (ctrl === this.ctrl) {
            if (canvas.width !== bmp.width) { canvas.width = bmp.width; canvas.height = bmp.height; }
            ctx.drawImage(bmp, 0, 0);
            this.lastFrame = Date.now();
            if (!$('#cam').classList.contains('playing')) this.state('');
          }
          bmp.close();
        }).catch(() => {}).finally(() => { busy = false; });
      }
    }
  },
};

async function initCam() {
  try {
    const s = await api('state');
    cam.count = s.cameras || 0;
  } catch { cam.count = 0; }
  $('#cam').hidden = !cam.count;
  $('#cam-name').textContent = 'Κάμερα ' + cam.n;
  cam.sync();
}
setInterval(() => cam.sync(), 2000);
window.addEventListener('blur', () => cam.sync());
window.addEventListener('focus', () => cam.sync());
document.addEventListener('visibilitychange', () => cam.sync());

// ---------------------------------------------------------------- εστίαση
let focused = null;
const remembered = {};   // τελευταία εστίαση ανά οθόνη

function scope() {
  return $('.dialog.active') || $('.view.active');
}

function focus(el) {
  if (!el) return;
  if (focused) focused.classList.remove('focused');
  focused = el;
  el.classList.add('focused');
  $$('.tile.near').forEach(t => t.classList.remove('near'));
  if (el.classList.contains('tile')) {
    el.previousElementSibling?.classList.add('near');
    el.nextElementSibling?.classList.add('near');
  }
  if (el.tagName === 'INPUT') el.focus(); else document.activeElement?.blur?.();
  el.scrollIntoView({ block: 'nearest' });
  const v = $('.view.active');
  if (v && v.contains(el)) remembered[v.id] = el;
}

// Επόμενο στοιχείο προς μια κατεύθυνση, με βάση τη θέση στην οθόνη.
function move(dir) {
  const items = $$('.focusable', scope());
  if (!items.length) return;
  if (!focused || !items.includes(focused)) return focus(items[0]);
  const a = focused.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of items) {
    if (el === focused) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    const ok = { left: dx < -5, right: dx > 5, up: dy < -5, down: dy > 5 }[dir];
    if (!ok) continue;
    const main = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
    const cross = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    const score = main + cross * 3;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) focus(best);
}

function show(viewId) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === viewId));
  document.body.classList.toggle('home', viewId === 'view-home');
  const v = $('#' + viewId);
  focus(remembered[viewId] && v.contains(remembered[viewId]) ? remembered[viewId] : $('.tile', v) || $('.focusable', v));
  cam.sync();
}

// ---------------------------------------------------------------- διάλογοι
let dialogDone = null;
function openDialog(id) {
  return new Promise(resolve => {
    const d = $('#' + id);
    d.dataset.prev = focused ? '1' : '';
    d._prevFocus = focused;
    d.classList.add('active');
    focus($('input.focusable', d) || $('[data-answer="no"]', d));
    cam.sync();
    dialogDone = answer => {
      d.classList.remove('active');
      dialogDone = null;
      focus(d._prevFocus);
      cam.sync();
      resolve(answer);
    };
  });
}

function confirmDialog(title, text, yes) {
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  return openDialog('dlg-confirm');
}

// ---------------------------------------------------------------- αρχική
async function loadApps() {
  const apps = await api('apps');
  const box = $('#tiles');
  box.innerHTML = '';
  for (const a of apps) {
    const t = document.createElement('div');
    t.className = 'tile focusable';
    t.style.setProperty('--c', a.color || '#333');
    t.dataset.id = a.id;
    t.dataset.type = a.type;
    t.innerHTML = `<img src="icons/${a.icon}" alt=""><span></span>`;
    t.querySelector('span').textContent = a.name;
    box.appendChild(t);
  }
  if ($('#view-home').classList.contains('active')) focus(remembered['view-home'] || $('.tile'));
}

async function launch(tile) {
  if (tile.id === 'cam') {
    cam.stop();
    toast('Άνοιγμα κάμερας…');
    return api('launch', { id: 'cameras' });
  }
  if (tile.dataset.type === 'internal') {
    if (tile.dataset.id === 'settings') { show('view-settings'); refreshSettings(); }
    return;
  }
  toast('Άνοιγμα ' + tile.querySelector('span').textContent + '…');
  await api('launch', { id: tile.dataset.id });
}

// ---------------------------------------------------------------- ρυθμίσεις
function renderVolume(v) {
  $('#vol-bar').style.width = v.volume + '%';
  $('#vol-value').textContent = v.muted ? 'Σίγαση' : v.volume + '%';
  $('#row-volume').classList.toggle('muted', v.muted);
}

async function refreshSettings() {
  const s = await api('state');
  renderVolume(s);
  $('#remote-url').textContent = `http://${s.ip}:${s.port}/remote`;
  api('wifi').then(nets => {
    const cur = nets.find(n => n.active);
    $('#wifi-current').textContent = cur ? cur.ssid : 'Χωρίς σύνδεση';
  });
}

async function volume(delta) {
  renderVolume(await api('volume', { delta }));
}

function signalBars(s) {
  const n = s > 75 ? 4 : s > 50 ? 3 : s > 25 ? 2 : 1;
  return '<span class="signal">' + [1, 2, 3, 4].map(i =>
    `<i class="${i <= n ? 'on' : ''}" style="height:${i * 25}%"></i>`).join('') + '</span>';
}

async function openWifi() {
  show('view-wifi');
  const list = $('#wifi-list');
  list.innerHTML = '<div class="row"><span class="label">Αναζήτηση δικτύων…</span></div>';
  const nets = await api('wifi');
  list.innerHTML = '';
  for (const n of nets) {
    const r = document.createElement('div');
    r.className = 'row focusable';
    r.dataset.ssid = n.ssid;
    r.dataset.secure = n.secure ? '1' : '';
    r.innerHTML = `<span class="label"></span>${n.active ? '<span class="tag">Συνδεδεμένο</span>' : ''}
      <span class="value">${n.secure ? '🔒' : ''}</span>${signalBars(n.signal)}`;
    r.querySelector('.label').textContent = n.ssid;
    list.appendChild(r);
  }
  if (!nets.length) list.innerHTML = '<div class="row"><span class="label">Δεν βρέθηκαν δίκτυα</span></div>';
  focus($('.focusable', list));
}

async function connectWifi(row) {
  const ssid = row.dataset.ssid;
  let password = '';
  if (row.dataset.secure) {
    $('#pw-title').textContent = ssid;
    $('#pw-input').value = '';
    if (await openDialog('dlg-password') !== 'yes') return;
    password = $('#pw-input').value;
  }
  toast('Σύνδεση στο ' + ssid + '…', 30000);
  const r = await api('wifi/connect', { ssid, password });
  toast(r.ok ? 'Συνδέθηκε στο ' + ssid : 'Αποτυχία σύνδεσης', 4000);
  if (r.ok) openWifi();
}

async function power(action) {
  const yes = action === 'reboot' ? 'Επανεκκίνηση' : 'Τερματισμός';
  const text = action === 'reboot' ? 'Το tvbox θα ξεκινήσει ξανά σε περίπου ένα λεπτό.'
                                   : 'Για να ανάψει ξανά, πάτα το κουμπί του Mac mini.';
  if (await confirmDialog(yes + ';', text, yes) === 'yes') {
    toast(yes + '…', 60000);
    api('power', { action });
  }
}

// ---------------------------------------------------------------- πλήκτρα
function activate(el) {
  if (!el) return;
  const d = el.closest('.dialog');
  if (d && el.dataset.answer) return dialogDone?.(el.dataset.answer);
  if (d && el.tagName === 'INPUT') return dialogDone?.('yes');
  if (el.classList.contains('tile') || el.id === 'cam') return launch(el);
  if (el.dataset.scene !== undefined) {
    $$('[data-scene]').forEach(x => x.classList.toggle('active', x === el));
    return;
  }
  if (el.dataset.ssid !== undefined) return connectWifi(el);
  switch (el.dataset.action) {
    case 'volume': return api('volume', { mute: 'toggle' }).then(renderVolume);
    case 'ac': return $('#ac').classList.toggle('on');
    case 'music': return toggleMusic();
    case 'wifi': return openWifi();
    case 'remote': return toast('Άνοιξε στο κινητό: ' + $('#remote-url').textContent, 6000);
    case 'reboot': case 'poweroff': return power(el.dataset.action);
  }
}

function back() {
  if (dialogDone) return dialogDone('no');
  const v = $('.view.active').id;
  if (v === 'view-wifi') show('view-settings');
  else if (v === 'view-settings') show('view-home');
}

document.addEventListener('keydown', e => {
  const inInput = e.target.tagName === 'INPUT';
  const k = e.key;
  if (inInput && !['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(k)) return;
  const onVolume = focused?.dataset.action === 'volume';
  const onAC = focused?.id === 'ac';
  switch (k) {
    case 'ArrowUp': move('up'); break;
    case 'ArrowDown': move('down'); break;
    case 'ArrowLeft': onVolume ? volume(-5) : onAC ? acStep(-1) : move('left'); break;
    case 'ArrowRight': onVolume ? volume(5) : onAC ? acStep(1) : move('right'); break;
    case 'Enter': case ' ': activate(focused); break;
    case 'Escape': case 'Backspace': case 'BrowserBack': back(); break;
    default: return;
  }
  e.preventDefault();
});

// Ποντίκι/touchpad: hover εστιάζει, κλικ ενεργοποιεί.
document.addEventListener('mousemove', e => {
  const el = e.target.closest('.focusable');
  if (el && el !== focused && scope().contains(el)) focus(el);
});
document.addEventListener('click', e => {
  const el = e.target.closest('.focusable');
  if (el && scope().contains(el)) { focus(el); activate(el); }
});

// Όταν το μενού ξαναέρχεται μπροστά (Home), γυρνάμε στα πλακίδια.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !dialogDone) show('view-home');
});
window.addEventListener('focus', () => { if (!dialogDone && $('#view-wifi').classList.contains('active') === false) refreshSettings(); });

document.body.classList.add('home');
loadApps()
  .then(initCam)
  .then(() => requestAnimationFrame(() => document.body.classList.remove('booting')))
  .catch(() => setTimeout(() => location.reload(), 2000));
