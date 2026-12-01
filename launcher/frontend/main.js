// tvbox HUD: δεδομένα, χωρική πλοήγηση με βελάκια/Enter/Esc και σύνδεση με τη 3D σκηνή.
//
// Παράμετροι δοκιμής στο URL:
//   ?t=2026-11-28T18:45   ψεύτικη ώρα          ?nofocus=1  κάμερα/3D χωρίς εστίαση παραθύρου
//   ?q=0.75               ανάλυση 3D (×)       ?fps=30     όριο καρέ 3D
//   ?aa=0                 χωρίς antialiasing   ?stats=1    fps στην επάνω γραμμή
//   ?gl=0                 χωρίς WebGL (εφεδρική εμφάνιση)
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

const params = new URLSearchParams(location.search);
if (params.has('nohud')) document.body.classList.add('nohud');   // δοκιμή: μόνο η 3D σκηνή
const timeOffset = params.has('t') ? new Date(params.get('t')) - Date.now() : 0;
const now = () => new Date(Date.now() + timeOffset);
const active = () => !document.hidden && (document.hasFocus() || params.has('nofocus'));
// Σκηνή που καλύπτει την αρχική: 'cozy' (τζάκι + Spotify κάτω δεξιά) | 'fireplace' (μόνο τζάκι)
let mode = null;

// ---------------------------------------------------------------- θέματα
// Τα χρώματα κάθε θέματος είναι στο hud.css ([data-theme]). Η επιλογή μένει στον
// browser του μενού (localStorage). Για δοκιμές: ?theme=espresso
const THEMES = [
  { id: 'holo', name: 'Ολόγραμμα', a: '#5fe3ff', b: '#0b1a2b' },
  { id: 'espresso', name: 'Espresso', a: '#e3a96b', b: '#2b1d14' },
  { id: 'amber', name: 'Κεχριμπάρι', a: '#ffb547', b: '#1d1b18' },
  { id: 'titanium', name: 'Τιτάνιο', a: '#dfe7ef', b: '#1b1e23' },
];
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* χωρίς αποθήκευση */ } },
};
let theme = THEMES.find(t => t.id === (params.get('theme') || store.get('tvbox-theme'))) || THEMES[0];

function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  return { accent: cs.getPropertyValue('--cy').trim(), spark: cs.getPropertyValue('--spark').trim() };
}
function applyTheme(t, save = true) {
  theme = t;
  if (t.id === 'holo') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t.id;
  const c = themeColors();
  scene?.setTheme(c.accent, c.spark);
  if (save) store.set('tvbox-theme', t.id);
  renderThemes();
}

// ---------------------------------------------------------------- 3D
let scene = null;
applyTheme(theme, false);
async function initScene() {
  if (params.get('gl') === '0') throw new Error('gl=0');
  const { createScene } = await import('./scene3d.js');
  scene = createScene($('#gl'), {
    scale: params.has('q') ? +params.get('q') : 1,
    fps: params.has('fps') ? +params.get('fps') : 60,
    antialias: params.get('aa') !== '0',
    timeOffset,
    ...themeColors(),
  });
}

// ---------------------------------------------------------------- ρυθμίσεις
// Κύρια σελίδα: θέμα, ένταση, WiFi (→ υποσελίδα δικτύων), κινητό (QR, μόνο
// πληροφορία), ισχύς (→ διάλογος επιβεβαίωσης). ↑/↓ γραμμή, ←/→ τιμή, Enter, Esc πίσω.
let settingsOpen = false;
let tasksOpen = false;
let sPage = 'main';          // main | wifi
let sRow = 0;
let powerSel = 0;
let confirmBox = null;       // { sel, resolve } όσο είναι ανοιχτός ο διάλογος
let pwInput = null;          // πεδίο κωδικού WiFi όσο γράφεται

function renderThemes() {
  const box = $('#themes');
  if (!box) return;
  if (!box.children.length) {
    for (const t of THEMES) {
      const el = document.createElement('div');
      el.className = 'swatch';
      el.dataset.theme = t.id;
      el.style.setProperty('--a', t.a);
      el.style.setProperty('--b', t.b);
      el.innerHTML = '<i></i><span></span>';
      el.querySelector('span').textContent = t.name;
      box.appendChild(el);
    }
  }
  for (const el of box.children) el.classList.toggle('on', el.dataset.theme === theme.id);
}

function renderSettingsVolume(v) {
  $('#s-vol-bar').style.width = (v.muted ? 0 : v.volume) + '%';
  $('#s-vol').textContent = v.muted ? 'MUTE' : v.volume + '%';
  gauge('g-vol', v.muted ? 0 : v.volume / 100, v.muted ? 'MUTE' : v.volume + '%');
}

const signalLevel = s => s > 75 ? 4 : s > 50 ? 3 : s > 25 ? 2 : 1;
const barsHTML = s => [1, 2, 3, 4].map(i => `<i class="${i <= signalLevel(s) ? 'on' : ''}"></i>`).join('');
const LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

function renderQR(url) {
  const box = $('#s-qr');
  if (box.dataset.url === url || typeof qrcode !== 'function') return;
  const q = qrcode(0, 'M');
  q.addData(url);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  box.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  box.dataset.url = url;
}

const FOOT = {
  theme: '<b>←/→</b> θέμα',
  volume: '<b>←/→</b> ένταση · <b>Enter</b> σίγαση',
  wifi: '<b>Enter</b> δίκτυα',
  power: '<b>←/→</b> επιλογή · <b>Enter</b>',
  net: '<b>↑/↓</b> δίκτυο · <b>Enter</b> σύνδεση',
};
const sRows = () => sPage === 'main' ? $$('#s-main .srow:not(.info)') : $$('#wlist .wrow');

function renderSettingsRows() {
  const rows = sRows();
  sRow = Math.max(0, Math.min(sRow, rows.length - 1));
  $$('#settings .srow, #settings .wrow').forEach(r => r.classList.remove('sel'));
  const cur = rows[sRow];
  cur?.classList.add('sel');
  if (sPage === 'wifi') cur?.scrollIntoView({ block: 'nearest' });
  $$('#s-main [data-row="power"] .sbtn').forEach((b, i) =>
    b.classList.toggle('sel', cur?.dataset.row === 'power' && i === powerSel));
  const key = sPage === 'main' ? cur?.dataset.row : 'net';
  $('#s-foot').innerHTML = pwInput
    ? 'Κωδικός από πληκτρολόγιο ή κινητό · <b>Enter</b> σύνδεση · <b>Esc</b> άκυρο'
    : `<b>↑/↓</b> επιλογή · ${FOOT[key] || ''} · <b>Esc</b> ${sPage === 'main' ? 'κλείσιμο' : 'πίσω'}`;
}

function showPage(page) {
  sPage = page;
  $('#s-main').hidden = page !== 'main';
  $('#s-wifi-page').hidden = page !== 'wifi';
  $('#s-title').textContent = page === 'main' ? 'Ρυθμίσεις' : 'Ρυθμίσεις · WiFi';
  $('#s-idx').textContent = page === 'main' ? '00' : '01';
}

async function refreshSettings() {
  try {
    const s = await api('state');
    renderSettingsVolume(s);
    const url = `http://${s.ip}:${s.port}/remote`;
    $('#s-remote').textContent = url.replace('http://', '');
    renderQR(url);
  } catch { /* */ }
  try {
    const st = await api('status');
    $('#s-wifi').textContent = st.wifi ? st.wifi.ssid : 'Χωρίς σύνδεση';
    $('#s-wifi-bars').innerHTML = barsHTML(st.wifi ? st.wifi.signal : 0);
    $('#s-wifi-bars').classList.toggle('off', !st.wifi);
  } catch { /* */ }
}

async function openSettings() {
  settingsOpen = true;
  showPage('main');
  sRow = 0;
  renderThemes();
  renderSettingsRows();
  document.body.classList.add('settings-open');
  scene?.dim(true);
  scene?.focus($('#settings'));
  cam.sync();
  refreshSettings();
}

function closeSettings() {
  settingsOpen = false;
  if (pwInput) cancelPassword();
  document.body.classList.remove('settings-open');
  scene?.dim(false);
  syncInner();
  cam.sync();
}

// ---- WiFi
async function openWifi() {
  showPage('wifi');
  sRow = 0;
  const list = $('#wlist');
  list.innerHTML = '<div class="wmsg">Αναζήτηση δικτύων…</div>';
  renderSettingsRows();
  let nets = [];
  try { nets = await api('wifi'); } catch { /* */ }
  if (sPage !== 'wifi') return;
  list.innerHTML = nets.length ? '' : '<div class="wmsg">Δεν βρέθηκαν δίκτυα</div>';
  for (const n of nets) {
    const r = document.createElement('div');
    r.className = 'wrow' + (n.active ? ' on' : '');
    r.dataset.ssid = n.ssid;
    r.dataset.secure = n.secure ? '1' : '';
    r.dataset.active = n.active ? '1' : '';
    r.innerHTML = `<div class="wline"><span class="sname"></span>${n.active ? '<span class="tag">ΣΥΝΔΕΔΕΜΕΝΟ</span>' : ''}
      <span class="lock">${n.secure ? LOCK : ''}</span><span class="bars">${barsHTML(n.signal)}</span></div>`;
    r.querySelector('.sname').textContent = n.ssid;
    list.appendChild(r);
  }
  renderSettingsRows();
}

function askPassword(row) {
  const box = document.createElement('div');
  // type=text με τελείες από CSS: με type=password ο Chrome ζητά «αποθήκευση κωδικού»
  // και το παράθυρό του δεν κλείνει από το τηλεκοντρόλ.
  box.className = 'pw';
  box.innerHTML = '<span class="lbl">ΚΩΔΙΚΟΣ</span><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false">';
  row.appendChild(box);
  row.classList.add('typing');
  pwInput = box.querySelector('input');
  pwInput.focus();
  renderSettingsRows();
}

function cancelPassword() {
  const row = pwInput.closest('.wrow');
  pwInput.closest('.pw').remove();
  row.classList.remove('typing');
  pwInput = null;
  renderSettingsRows();
}

async function connectWifi(row, password = '') {
  const ssid = row.dataset.ssid;
  if (pwInput) cancelPassword();
  toast('Σύνδεση · ' + ssid, 45000);
  let r = { ok: false };
  try { r = await api('wifi/connect', { ssid, password }); } catch { /* */ }
  toast(r.ok ? 'Συνδέθηκε · ' + ssid : 'Αποτυχία σύνδεσης', 4000);
  refreshSettings();
  if (r.ok && sPage === 'wifi') openWifi();
}

function wifiEnter(row) {
  if (!row || row.dataset.active) return;
  if (row.dataset.secure) return askPassword(row);
  connectWifi(row);
}

// ---- ισχύς
function confirmDialog(title, text, yes) {
  $('#c-title').textContent = title;
  $('#c-text').textContent = text;
  $('#c-yes').textContent = yes;
  $('#confirm').hidden = false;
  $('#settings').classList.add('confirming');
  return new Promise(resolve => {
    confirmBox = { sel: 0, resolve };
    renderConfirm();
  });
}
function renderConfirm() {
  $$('#confirm .sbtn').forEach((b, i) => b.classList.toggle('sel', i === confirmBox.sel));
}
function closeConfirm(answer) {
  const { resolve } = confirmBox;
  confirmBox = null;
  $('#confirm').hidden = true;
  $('#settings').classList.remove('confirming');
  resolve(answer);
}

async function power(action) {
  const yes = action === 'reboot' ? 'Επανεκκίνηση' : 'Τερματισμός';
  const text = action === 'reboot' ? 'Το tvbox θα ξεκινήσει ξανά σε περίπου ένα λεπτό.'
                                   : 'Για να ανάψει ξανά, πάτα το κουμπί του Mac mini.';
  if (await confirmDialog(yes + ';', text, yes) === 'yes') {
    toast(yes + '…', 60000);
    api('power', { action }).catch(() => {});
  }
}

// ---- πλήκτρα (επιστρέφει true αν το πλήκτρο «καταναλώθηκε»)
const BACK = ['Escape', 'Backspace', 'BrowserBack'];
function settingsKey(k) {
  const d = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0;
  if (confirmBox) {
    if (d) { confirmBox.sel = d > 0 ? 1 : 0; renderConfirm(); }
    else if (k === 'Enter') closeConfirm(confirmBox.sel ? 'yes' : 'no');
    else if (BACK.includes(k)) closeConfirm('no');
    else return false;
    return true;
  }
  if (pwInput) {
    // Ό,τι άλλο (γράμματα, Backspace, ←/→) πάει στο πεδίο.
    if (k === 'Enter') connectWifi(pwInput.closest('.wrow'), pwInput.value);
    else if (k === 'Escape' || k === 'BrowserBack') cancelPassword();
    else return false;
    return true;
  }
  const rows = sRows();
  if (k === 'ArrowUp' || k === 'ArrowDown') {
    if (rows.length) sRow = (sRow + (k === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length;
    renderSettingsRows();
    return true;
  }
  if (BACK.includes(k)) {
    if (sPage === 'wifi') { showPage('main'); sRow = 2; renderSettingsRows(); refreshSettings(); }
    else closeSettings();
    return true;
  }
  if (sPage === 'wifi') {
    if (k === 'Enter') wifiEnter(rows[sRow]);
    return ['Enter', 'ArrowLeft', 'ArrowRight'].includes(k);
  }
  const row = rows[sRow]?.dataset.row;
  if (row === 'theme' && d) {
    const i = THEMES.indexOf(theme);
    applyTheme(THEMES[(i + d + THEMES.length) % THEMES.length]);
  } else if (row === 'volume' && d) api('volume', { delta: 5 * d }).then(renderSettingsVolume);
  else if (row === 'volume' && k === 'Enter') api('volume', { mute: 'toggle' }).then(renderSettingsVolume);
  else if (row === 'wifi' && k === 'Enter') openWifi();
  else if (row === 'power' && d) { powerSel = d > 0 ? 1 : 0; renderSettingsRows(); }
  else if (row === 'power' && k === 'Enter') power(powerSel ? 'poweroff' : 'reboot');
  else return ['Enter', 'ArrowLeft', 'ArrowRight'].includes(k);
  return true;
}

function settingsClick(e) {
  const t = e.target;
  if (confirmBox) {
    const b = t.closest('#confirm .sbtn');
    if (b) closeConfirm(b.dataset.answer);
    return;
  }
  if (pwInput && t.closest('.pw')) return;
  const sw = t.closest('.swatch');
  if (sw) return applyTheme(THEMES.find(x => x.id === sw.dataset.theme));
  const pb = t.closest('[data-row="power"] .sbtn');
  if (pb) return power(pb.dataset.action);
  if (t.closest('[data-row="wifi"]')) return openWifi();
  const wr = t.closest('.wrow');
  if (wr) { sRow = sRows().indexOf(wr); renderSettingsRows(); return wifiEnter(wr); }
  if (!t.closest('#settings')) closeSettings();
}
function syncScene() { scene?.setActive(active() && !mode); }

// «Ήσυχη» λειτουργία: χωρίς πλήκτρο για 20″, η σκηνή πέφτει στα 30 fps (οι αργές
// κινήσεις δεν διαφέρουν, η GPU και η θερμοκρασία πέφτουν). Με το πρώτο πλήκτρο: 60.
const IDLE_MS = 20000;
let lastInput = performance.now();
function wake() {
  lastInput = performance.now();
  if (!params.has('fps')) scene?.setFpsCap(60);
}
setInterval(() => {
  if (!params.has('fps') && performance.now() - lastInput > IDLE_MS) scene?.setFpsCap(30);
}, 2000);

// ---------------------------------------------------------------- μέτρηση καρέ (stats)
// Ρυθμός requestAnimationFrame του browser, ανεξάρτητα από τη 3D σκηνή.
const rafMeter = { fps: 0, n: 0, t: performance.now() };
if (params.has('stats')) {
  const loop = now => {
    rafMeter.n++;
    if (now - rafMeter.t >= 1000) { rafMeter.fps = rafMeter.n * 1000 / (now - rafMeter.t); rafMeter.n = 0; rafMeter.t = now; }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- ώρα
function tick() {
  const d = now();
  const hm = d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const hms = d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const date = d.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
  for (const el of $$('[data-clock]')) if (el.textContent !== hm) el.textContent = hm;
  for (const el of $$('[data-clock-s]')) el.textContent = hms;
  for (const el of $$('[data-date]')) if (el.textContent !== date) el.textContent = date;
  if (params.has('stats')) {
    const fps = scene ? scene.fps : rafMeter.fps;
    $('#top-sys').textContent = `FPS · ${fps.toFixed(0)}`;
    // κάθε 5″ και στο log του backend (journalctl --user -u tvbox-backend)
    if (d.getSeconds() % 5 === 0 && active()) {
      api('log', { tag: params.get('tag') || '', fps: +fps.toFixed(1), raf: +rafMeter.fps.toFixed(1), gl: !!scene, q: params.get('q') || '1', aa: params.get('aa') || '1',
                   fpsCap: params.get('fps') || '60', w: innerWidth, h: innerHeight, dpr: devicePixelRatio }).catch(() => {});
    }
  }
}

function greet() {
  const h = now().getHours();
  $('#greet').textContent = h < 5 ? 'Καληνύχτα' : h < 12 ? 'Καλημέρα' : h < 18 ? 'Καλό απόγευμα' : 'Καλησπέρα';
}

// ---------------------------------------------------------------- εικονίδια
const ICONS = {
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
  flower: '<circle cx="12" cy="12" r="2.4"/><path d="M12 9.6C10.5 6.5 10.8 4 12 3c1.2 1 1.5 3.5 0 6.6M14.4 12c3.1-1.5 5.6-1.2 6.6 0-1 1.2-3.5 1.5-6.6 0M12 14.4c1.5 3.1 1.2 5.6 0 6.6-1.2-1-1.5-3.5 0-6.6M9.6 12C6.5 13.5 4 13.2 3 12c1-1.2 3.5-1.5 6.6 0"/>',
  cozy: '<path d="M5 10h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z"/><path d="M16 11.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8.5 3.5c-.8 1 .8 2-.1 3M12 3.5c-.8 1 .8 2-.1 3"/>',
  fire: '<path d="M12 21c-3.6 0-6-2.4-6-5.6 0-3.4 2.6-5.2 3.4-8.4 1.9 1.3 2.9 3 3 4.8 1-.7 1.6-1.8 1.8-3 2 1.6 3.8 4 3.8 6.6 0 3.2-2.4 5.6-6 5.6z"/><path d="M12 21c-1.5 0-2.6-1-2.6-2.5 0-1.4 1.1-2.3 1.6-3.6 1.7 1 3.6 2.2 3.6 3.6 0 1.5-1.1 2.5-2.6 2.5z"/>',
  away: '<path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/><path d="M10 19v-4.5h4V19"/>',
};
const svgIcon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
function paintIcons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    if (el.querySelector('svg')) continue;
    el.insertAdjacentHTML('afterbegin', svgIcon(el.dataset.icon));
  }
}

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

let maskSeq = 0;
function weatherIcon(code, day) {
  const kind = wmoKind(code);
  const cloud = 'M7 18.5h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.1 9.6 4.5 4.5 0 0 0 7 18.5z';
  const rays = (cx, cy, r1, r2, only) => [0, 45, 90, 135, 180, 225, 270, 315]
    .filter(a => !only || only.includes(a)).map(a => {
      const t = a * Math.PI / 180;
      return `M${(cx + Math.cos(t) * r1).toFixed(2)} ${(cy + Math.sin(t) * r1).toFixed(2)}L${(cx + Math.cos(t) * r2).toFixed(2)} ${(cy + Math.sin(t) * r2).toFixed(2)}`;
    }).join('');
  const sun = `<circle cx="12" cy="12" r="4.2"/><path d="${rays(12, 12, 6.6, 9)}"/>`;
  const moon = '<path d="M19 14.6A7.4 7.4 0 0 1 9.4 5a7.4 7.4 0 1 0 9.6 9.6z"/>';
  let body;
  if (kind === 'clear') body = day ? sun : moon;
  else if (kind === 'partly') {
    const id = 'wm' + (++maskSeq);
    const peek = day
      ? `<circle cx="9" cy="8.5" r="3.2"/><path d="${rays(9, 8.5, 5, 6.8, [135, 180, 225, 270, 315])}"/>`
      : '<path d="M13.2 9.6A4.6 4.6 0 0 1 7.2 3.6a4.6 4.6 0 1 0 6 6z"/>';
    body = `<mask id="${id}"><rect width="24" height="24" fill="#fff"/><path d="${cloud}" transform="translate(2.5 2)" fill="#000" stroke="#000" stroke-width="3"/></mask>
      <g mask="url(#${id})">${peek}</g><path d="${cloud}" transform="translate(2.5 2)"/>`;
  } else {
    const up = `<path d="${cloud}" transform="translate(0 -3.5)"/>`;
    const below = {
      cloud: '', fog: '<path d="M5 18.5h14M7 21.5h10"/>',
      drizzle: '<path d="M8 18.5v.5M12 19.5v.5M16 18.5v.5M10 21.5v.5M14 21.5v.5"/>',
      rain: '<path d="M8.5 17.5l-1.2 3.5M12.5 17.5l-1.2 3.5M16.5 17.5l-1.2 3.5"/>',
      snow: '<path d="M8 18.5v.1M12 20v.1M16 18.5v.1M10 22v.1M14 22v.1" stroke-width="2.4"/>',
      storm: '<path d="M12.5 15.5l-2.5 4h3.5l-2 4"/>',
    }[kind];
    body = kind === 'cloud' ? `<path d="${cloud}" transform="translate(0 -1.5)"/>` : up + below;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

const deg = v => Math.round(v) + '°';
const info = { temp: null, wifi: null, cam: false };
let sunTimes = null;

let wx = null;      // τελευταία απάντηση /api/weather
let wDay = 0;       // μέρα που δείχνει το πάνελ (0 = τώρα), αλλάζει με ←/→

const dayName = (i, long) => i === 0 ? 'Σήμερα'
  : new Date(wx.daily.time[i] + 'T12:00').toLocaleDateString('el-GR', { weekday: long ? 'long' : 'short' });

function renderWeatherMain() {
  if (!wx) return;
  const c = wx.current, d = wx.daily, i = wDay;
  const code = i === 0 ? c.weather_code : d.weather_code[i];
  $('#w-icon').innerHTML = weatherIcon(code, i === 0 ? c.is_day : 1);
  $('#w-temp').textContent = Math.round(i === 0 ? c.temperature_2m : d.temperature_2m_max[i]);
  $('#w-desc').textContent = (i === 0 ? '' : dayName(i, true).replace(/^./, s => s.toUpperCase()) + ' · ') + (WMO[code] || '');
  const rows = i === 0
    ? [['HUM', c.relative_humidity_2m + '%'], ['WIND', Math.round(c.wind_speed_10m) + ' km/h'], ['CLOUD', (c.cloud_cover ?? '–') + '%']]
    : [['MAX', deg(d.temperature_2m_max[i])], ['MIN', deg(d.temperature_2m_min[i])],
       ['SUN', `${d.sunrise[i].slice(11, 16)}–${d.sunset[i].slice(11, 16)}`]];
  $('#w-kv').innerHTML = rows.map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join('');
  $$('#w-days li').forEach((li, j) => li.classList.toggle('sel', j === i));
}

function renderWeather(w) {
  wx = w;
  const c = w.current;
  $('#w-place').textContent = w.place || 'Θεσσαλονίκη';
  info.temp = Math.round(c.temperature_2m);
  const d = w.daily;
  const days = $('#w-days');
  days.innerHTML = '';
  for (let i = 0; i < Math.min(5, d.time.length); i++) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="d">${dayName(i)}</span>${weatherIcon(d.weather_code[i], 1)}
      <span class="t"><b>${deg(d.temperature_2m_max[i])}</b> ${deg(d.temperature_2m_min[i])}</span>`;
    days.appendChild(li);
  }
  wDay = Math.min(wDay, days.children.length - 1);
  renderWeatherMain();
  sunTimes = { rise: d.sunrise[0].slice(11, 16), set: d.sunset[0].slice(11, 16) };
  renderSun();
  renderTicker();
}

async function loadWeather() {
  try {
    const r = await fetch('/api/weather');
    if (r.ok) renderWeather(await r.json());
  } catch { /* χωρίς δίκτυο */ }
}

// τόξο ημέρας: πού βρίσκεται ο ήλιος ανάμεσα σε ανατολή και δύση
function renderSun() {
  if (!sunTimes) return;
  $('#sun-rise').textContent = '↑ ' + sunTimes.rise;
  $('#sun-set').textContent = sunTimes.set + ' ↓';
  const mins = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const d = now();
  const f = Math.min(1, Math.max(0, (d.getHours() * 60 + d.getMinutes() - mins(sunTimes.rise)) / (mins(sunTimes.set) - mins(sunTimes.rise))));
  // σημείο της καμπύλης Q(10,58)-(100,-26)-(190,58)
  const x = (1 - f) ** 2 * 10 + 2 * (1 - f) * f * 100 + f * f * 190;
  const y = (1 - f) ** 2 * 58 + 2 * (1 - f) * f * -26 + f * f * 58;
  const dot = $('#sun-dot');
  dot.setAttribute('cx', x.toFixed(1));
  dot.setAttribute('cy', y.toFixed(1));
  $('#sun-done').style.strokeDasharray = `${(f * 100).toFixed(1)} 100`;
}

// ---------------------------------------------------------------- εορτολόγιο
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
const FEASTS = { '-59': 'Τσικνοπέμπτη', '-48': 'Καθαρά Δευτέρα', '-7': 'Κυριακή των Βαΐων',
  '-3': 'Μεγάλη Πέμπτη', '-2': 'Μεγάλη Παρασκευή', '-1': 'Μεγάλο Σάββατο', 0: 'Πάσχα',
  1: 'Δευτέρα του Πάσχα', 39: 'Ανάληψη', 49: 'Πεντηκοστή', 50: 'Αγίου Πνεύματος' };

let namedays = null;
let ndOff = 0;      // μέρες από σήμερα (←/→ στο εορτολόγιο)
function namedaysFor(date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const key = `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const easter = orthodoxEaster(day.getFullYear());
  const off = Math.round((day - easter) / 86400000);
  let names = [...(namedays.fixed[key] || [])];
  const ez = namedays.easter[String(off)];
  if (ez) names.push(...ez.names);
  const feast = FEASTS[off] || '';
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
  const day = new Date(now().getTime() + ndOff * 86400000);
  const { names, feast } = namedaysFor(day);
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` +${names.length - 3}` : '';
  const upper = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const when = ndOff === 0 ? 'ΣΗΜΕΡΑ' : ndOff === 1 ? 'ΑΥΡΙΟ' : ndOff === -1 ? 'ΧΘΕΣ'
    : upper(day.toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'short' }));
  $('#nd-label').textContent = feast ? `${when} · ${upper(feast)}` : when;
  $('#nd-names').textContent = names.length ? shown + more : (feast || 'Καμία γνωστή γιορτή');
}

// ---------------------------------------------------------------- κατάσταση
function gauge(id, frac, text, hot = false) {
  const g = $('#' + id);
  g.querySelector('.g-val').style.strokeDasharray = `${Math.round(Math.min(1, Math.max(0, frac)) * 100)} 100`;
  g.querySelector('b').textContent = text;
  g.classList.toggle('hot', hot);
}

async function renderStatus() {
  if (!active()) return;
  let s;
  try { s = await api('status'); } catch { return; }
  if (s.cpu != null) gauge('g-cpu', s.cpu / 100, s.cpu + '%', s.cpu > 85);
  if (s.temp != null) gauge('g-temp', (s.temp - 30) / 60, s.temp + '°', s.temp > 80);
  const sig = s.wifi ? s.wifi.signal : 0;
  gauge('g-wifi', sig / 100, s.wifi ? sig + '%' : 'OFF', !s.wifi);
  gauge('g-vol', s.muted ? 0 : s.volume / 100, s.muted ? 'MUTE' : s.volume + '%');
  info.wifi = s.wifi;
  const net = $('#top-net');
  net.textContent = s.wifi ? `NET · ${s.wifi.ssid} · ${sig}%` : 'NET · OFFLINE';
  net.classList.toggle('warn', !s.wifi);
  const warn = !s.wifi || (s.temp != null && s.temp > 80);
  if (!params.has('stats')) {
    $('#top-sys').textContent = warn ? 'SYS · CHECK' : 'SYS · OK';
    $('#top-sys').classList.toggle('warn', warn);
  }
  renderTicker();
}

function renderTicker() {
  const parts = [];
  if (cam.count) parts.push(`CAM-0${cam.n} ${info.cam ? 'ONLINE' : 'STANDBY'}`);
  if (info.temp != null) parts.push(`EXT ${info.temp}°C`);
  parts.push(info.wifi ? `NET ${info.wifi.signal}%` : 'NET OFFLINE');
  $('#ticker').textContent = parts.join('  ·  ');
}

// ---------------------------------------------------------------- dummy widgets (μόνο οπτικά)
const ac = { temp: 22, min: 16, max: 30 };
function renderAC() {
  const f = (ac.temp - ac.min) / (ac.max - ac.min);
  $('#ac-temp').textContent = ac.temp;
  $('#ac-target').textContent = ac.temp + '°';
  $('#ac-level').style.strokeDasharray = `${(f * 75).toFixed(1)} 100`;
  const a = (135 + f * 270) * Math.PI / 180;     // από κάτω αριστερά, δεξιόστροφα
  const k = $('#ac-knob');
  k.setAttribute('cx', (100 + 84 * Math.cos(a)).toFixed(1));
  k.setAttribute('cy', (100 + 84 * Math.sin(a)).toFixed(1));
  $('#ac-state').textContent = $('#ac').classList.contains('on') ? 'ΨΥΞΗ · ON' : 'OFF';
}
function acStep(d) {
  ac.temp = Math.min(ac.max, Math.max(ac.min, ac.temp + d));
  renderAC();
}
// Spotify Connect (spotifyd στο tvbox): κατάσταση από το /api/spotify (MPRIS).
// Η πρόοδος προχωρά τοπικά ανάμεσα στις ερωτήσεις.
let spot = { status: 'Stopped' }, spotAt = 0;
const mmss = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

function renderSpotify(s) {
  spot = s;
  spotAt = performance.now();
  const on = s.status === 'Playing' || s.status === 'Paused';
  const playing = s.status === 'Playing';
  $('#music').classList.toggle('playing', playing);
  $('#music').classList.toggle('has-track', on);
  const play = $('#music .play');
  const icon = playing ? 'pause' : 'play';
  if (play.dataset.icon !== icon) { play.dataset.icon = icon; play.innerHTML = svgIcon(icon); }
  $('#m-title').textContent = on ? s.title : 'Δεν παίζει τίποτα';
  $('#m-sub').textContent = on ? [s.artist, s.album].filter(Boolean).join(' · ') : 'Συσκευή: TV Σαλόνι';
  const img = $('#m-art');
  if (on && s.art) {
    if (img.getAttribute('src') !== s.art) img.src = s.art;
    img.hidden = false;
  } else img.hidden = true;
  renderSpotProgress();
}
function renderSpotProgress() {
  const on = spot.status === 'Playing' || spot.status === 'Paused';
  const len = spot.length || 0;
  const pos = !on ? 0 : Math.min(len, spot.position + (spot.status === 'Playing' ? performance.now() - spotAt : 0));
  $('#m-bar').style.width = len ? (pos / len * 100).toFixed(2) + '%' : '0%';
  $('#m-time').textContent = on && len ? `${mmss(pos)} / ${mmss(len)}` : '';
}
async function loadSpotify() {
  if (!active() || launching) return;
  try { renderSpotify(await api('spotify')); } catch { /* */ }
}
async function spotifyCmd(action) {
  try { renderSpotify(await api('spotify', { action })); } catch { /* */ }
}
function toggleMusic() { tap($('#music .play')); return spotifyCmd('play-pause'); }

// ---------------------------------------------------------------- κάμερα
// MJPEG από το backend (μόνο 127.0.0.1), διαβάζεται με fetch και ζωγραφίζεται σε canvas.
const cam = {
  count: 0, n: 1, ctrl: null, lastFrame: 0, retryAt: 0,

  wanted() { return this.count > 0 && active() && !launching && !settingsOpen && !tasksOpen && !mode; },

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
    const on = !text;
    if (info.cam !== on) { info.cam = on; renderTicker(); }
  },

  stop() {
    this.ctrl?.abort();
    this.ctrl = null;
    this.lastFrame = 0;
    this.state('ΣΥΝΔΕΣΗ…');
  },

  fail() {
    this.stop();
    this.state('ΧΩΡΙΣ ΣΗΜΑ · ΝΕΑ ΠΡΟΣΠΑΘΕΙΑ');
    this.retryAt = Date.now() + 5000;
  },

  async start() {
    const ctrl = this.ctrl = new AbortController();
    this.state('ΣΥΝΔΕΣΗ…');
    this.lastFrame = Date.now() + 8000;
    try {
      const r = await fetch(`/api/cam/${this.n}.mjpg`, { signal: ctrl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      await this.read(r.body.getReader(), ctrl);
      throw new Error('τέλος ροής');
    } catch {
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
        if (busy) continue;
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
  $('#cam-name').textContent = 'CAM-0' + cam.n;
  cam.sync();
}

// ---------------------------------------------------------------- πλοήγηση
// ↑/↓: από στάση σε στάση, με σταθερή σειρά σε κύκλο γύρω από την οθόνη (↓ = επόμενη):
//      Καιρός → Κλιματιστικό → Εορτολόγιο → εφαρμογές (μία-μία) → Σύστημα → Σκηνές →
//      Spotify (εξώφυλλο, πλήκτρα) → Κάμερα → Καιρός.
// ←/→: μέσα στο widget (θερμοκρασία, σκηνή, μέρα πρόγνωσης…)· στις εφαρμογές, η διπλανή.
// Enter: η κύρια ενέργεια.
const ORDER = ['weather', 'ac', 'feast', 'apps', 'sys', 'scenes', 'music', 'cam'];
let focused = null;      // η στάση με την εστίαση (widget ή εφαρμογή)

const navItems = () => ORDER.flatMap(id => id === 'apps' ? $$('.app') : [$('#' + id)])
  .filter(el => el && !el.hidden);
const isApp = el => el?.classList.contains('app');

function syncInner() {
  scene?.focus(focused);
}

function focus(el) {
  if (!el) return;
  if (focused && focused !== el) {
    focused.classList.remove('focused');
    leave(focused);
  }
  focused = el;
  el.classList.add('focused');
  syncInner();
}

// Φεύγοντας από ένα widget, οι «προσωρινές» επιλογές γυρνούν στο σήμερα.
function leave(el) {
  if (el.id === 'weather' && wDay) { wDay = 0; renderWeatherMain(); }
  if (el.id === 'feast' && ndOff) { ndOff = 0; renderNamedays(); }
}

// Το πάνελ μουσικής έχει δύο στάσεις: εξώφυλλο (Enter → Spotify σε πλήρη οθόνη)
// και πλήκτρα (←/→ κομμάτι, Enter αναπαραγωγή).
let musicPart = 'controls';
function setMusicPart(p) {
  musicPart = p;
  $('#music').classList.toggle('on-art', p === 'art');
  $('#music .hint').innerHTML = p === 'art'
    ? '<b>Enter</b> άνοιγμα Spotify'
    : '<b>←/→</b> κομμάτι · <b>Enter</b> αναπαραγωγή';
}

function moveVertical(d) {
  if (focused?.id === 'music') {
    if (d < 0 && musicPart === 'controls') return setMusicPart('art');
    if (d > 0 && musicPart === 'art') return setMusicPart('controls');
  }
  const items = navItems();
  const i = items.indexOf(focused);
  const next = items[(i + d + items.length) % items.length];
  if (next?.id === 'music') setMusicPart(d > 0 ? 'art' : 'controls');
  focus(next);
}

function openSpotify() {
  const el = $('.app[data-id="spotify"]');
  if (el) launch(el);
}

function tap(el) {          // σύντομη «λάμψη» σε κουμπί που πατήθηκε
  el.classList.remove('tap');
  void el.offsetWidth;
  el.classList.add('tap');
}

async function horizontal(d) {
  if (isApp(focused)) {
    const apps = $$('.app');
    return focus(apps[Math.min(apps.length - 1, Math.max(0, apps.indexOf(focused) + d))]);
  }
  switch (focused?.id) {
    case 'ac': return acStep(d);
    case 'scenes': {
      const sc = $$('[data-scene]');
      const i = Math.min(sc.length - 1, Math.max(0, sc.findIndex(x => x.classList.contains('active')) + d));
      sc.forEach((x, j) => x.classList.toggle('active', j === i));
      return;
    }
    case 'weather':
      if (!wx) return;
      wDay = Math.min(Math.min(5, wx.daily.time.length) - 1, Math.max(0, wDay + d));
      return renderWeatherMain();
    case 'feast':
      ndOff = Math.min(30, Math.max(-30, ndOff + d));
      return renderNamedays();
    case 'music':
      if (musicPart === 'art') return;
      tap($(d < 0 ? '#music [data-icon="prev"]' : '#music [data-icon="next"]'));
      return spotifyCmd(d < 0 ? 'previous' : 'next');
    case 'cam':
      if (cam.count < 2) return;
      cam.n = (cam.n - 1 + d + cam.count) % cam.count + 1;
      $('#cam-name').textContent = 'CAM-0' + cam.n;
      cam.stop();
      return cam.sync();
    case 'sys': {
      const v = await api('volume', { delta: 5 * d });
      return gauge('g-vol', v.muted ? 0 : v.volume / 100, v.muted ? 'MUTE' : v.volume + '%');
    }
  }
}

// ---------------------------------------------------------------- εφαρμογές
let launching = false;

function layoutApps() {
  const els = $$('.app');
  const n = els.length;
  const W = innerWidth / innerHeight * 100;                  // πλάτος σε vh
  const spread = Math.min(32, 6.5 * (n - 1));
  els.forEach((el, i) => {
    const t = n > 1 ? (i - (n - 1) / 2) / ((n - 1) / 2) : 0;   // -1 … 1
    el.style.left = `${W / 2 + t * spread}vh`;
    el.style.top = `${90 - t * t * 6}vh`;    // τόξο: άκρες ψηλότερα
  });
}

async function loadApps() {
  const apps = await api('apps');
  const box = $('#app-icons');
  box.innerHTML = '';
  for (const a of apps) {
    const el = document.createElement('div');
    el.className = 'app';
    el.dataset.id = a.id;
    el.dataset.type = a.type;
    el.innerHTML = `<img src="icons/${a.icon}" alt=""><span></span>`;
    el.querySelector('span').textContent = a.name;
    box.appendChild(el);
  }
  layoutApps();
  scene?.setApps($$('.app').map((el, i) => ({ ...apps[i], el })));
  // ?focus=cam|ac|music|…|<id εφαρμογής>: αρχική εστίαση (για δοκιμές/στιγμιότυπα)
  const f = params.get('focus');
  focus($(`.app[data-id="${f}"]`) || (f && f !== 'apps' && ORDER.includes(f) && $('#' + f)) || homeFocus());
}

async function launch(el) {
  if (launching) return;
  const id = el.id === 'cam' ? 'cameras' : el.dataset.id;
  if (el.dataset.type === 'internal') {
    if (el.dataset.id === 'settings') openSettings();
    return;
  }
  launching = true;
  cam.stop();
  document.body.classList.add('launching');
  const name = el.id === 'cam' ? 'κάμερα' : el.querySelector('span').textContent;
  await (scene ? scene.launch(id) : Promise.resolve());
  toast('Άνοιγμα · ' + name);
  api('launch', { id }).catch(() => {});
  // Στην TV το παράθυρο της εφαρμογής κρύβει το μενού και επιστρέφουμε με Home.
  // Στον Mac (mock) δεν ανοίγει τίποτα: επιστροφή μόνοι μας μετά από λίγο.
  if (location.port !== '8080') setTimeout(restore, 1800);
}

// Κάθε φορά που εμφανίζεται η αρχική (εκκίνηση, επιστροφή με Home): εστίαση στο Stremio.
const homeFocus = () => $('.app[data-id="stremio"]') || $('.app');

function restore() {
  if (!launching) return;
  launching = false;
  wake();
  focus(homeFocus());
  document.body.classList.remove('launching');
  scene?.restore();
  cam.sync();
}

// ---------------------------------------------------------------- εργασίες (task manager)
// Enter στο πάνελ Σύστημα. Μία κάρτα ανά εφαρμογή που τρέχει (/api/tasks, κάθε 2 s):
// CPU (% όλου του μηχανήματος, δακτύλιος + γράφημα 60″), μνήμη, κατάσταση.
// ←/→ κάρτα · ↓/Enter ενέργειες (Μπροστά, Επανεκκίνηση, Κλείσιμο) · ↑/Esc πίσω.
const T_HIST = 30;
const T_ACTS = [['front', 'Μπροστά'], ['restart', 'Επανεκκίνηση'], ['close', 'Κλείσιμο']];
const T_STATE = { front: 'ΜΠΡΟΣΤΑ', hidden: 'ΚΡΥΦΗ', menu: 'ΑΡΧΙΚΗ' };
let tList = [], tHist = {}, tIdx = 0, tAct = -1, tTimer = null;

const fmtMem = b => b >= 1e9 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1048576) + ' MB';

async function openTasks() {
  tasksOpen = true;
  tIdx = 0; tAct = -1;
  document.body.classList.add('tasks-open');
  scene?.dim(true);
  scene?.focus($('#tasks'));
  cam.sync();
  await loadTasks();
  tIdx = Math.max(0, tList.findIndex(t => t.state === 'front'));
  renderTaskSel();
  clearInterval(tTimer);
  tTimer = setInterval(loadTasks, 2000);
}

function closeTasks() {
  if (!tasksOpen) return;
  tasksOpen = false;
  clearInterval(tTimer);
  document.body.classList.remove('tasks-open');
  scene?.dim(false);
  syncInner();
  cam.sync();
}

async function loadTasks(data) {
  let d = data;
  if (!d) { try { d = await api('tasks'); } catch { return; } }
  if (!tasksOpen) return;
  for (const t of d.tasks) {
    const h = tHist[t.id] || (tHist[t.id] = []);
    if (t.cpu != null) h.push(t.cpu);
    if (h.length > T_HIST) h.shift();
  }
  const ids = d.tasks.map(t => t.id).join();
  const rebuild = ids !== tList.map(t => t.id).join() || !document.querySelector('.tcard');
  tList = d.tasks;
  if (rebuild) buildTaskCards();
  const cards = $$('.tcard');
  tList.forEach((t, i) => renderTaskCard(cards[i], t));
  const cpu = tList.reduce((a, t) => a + (t.cpu || 0), 0);
  $('#t-cpu').textContent = Math.round(cpu) + '%';
  $('#t-mem').textContent = `${fmtMem(d.mem_used)} / ${fmtMem(d.mem_total)}`;
  $('#t-mem-bar').style.width = (100 * d.mem_used / d.mem_total).toFixed(1) + '%';
  $('#t-temp').textContent = d.temp != null ? d.temp + '°' : '–';
  $('#t-count').textContent = String(tList.length).padStart(2, '0');
}

function buildTaskCards() {
  const box = $('#t-cards');
  box.innerHTML = tList.length ? '' : '<div class="t-msg">Δεν τρέχει καμία εφαρμογή</div>';
  for (const t of tList) {
    const c = document.createElement('div');
    c.className = 'tcard';
    c.dataset.id = t.id;
    const ico = t.id === 'menu' ? `<span class="t-ico">${svgIcon('away')}</span>` : `<img src="icons/${t.icon}" alt="">`;
    c.innerHTML = `<div class="t-head">${ico}<span class="t-name"></span></div>
      <span class="t-state"></span>
      <div class="t-gauge"><svg viewBox="0 0 40 40"><circle class="g-bg" cx="20" cy="20" r="17"/><circle class="g-val" cx="20" cy="20" r="17" pathLength="100"/></svg>
        <div class="t-val"><b>–</b><span>CPU</span></div></div>
      <svg class="t-spark" viewBox="0 0 100 30" preserveAspectRatio="none"><path class="area"/><path class="line"/></svg>
      <div class="kv"><span>MEM</span><b class="t-mem-v">–</b></div>
      <div class="t-actions">${t.closable ? T_ACTS.map(([a, l]) => `<span class="sbtn${a === 'close' ? ' danger' : ''}" data-act="${a}">${l}</span>`).join('') : ''}</div>`;
    c.querySelector('.t-name').textContent = t.name;
    box.appendChild(c);
  }
  tIdx = Math.min(tIdx, Math.max(0, tList.length - 1));
  tAct = -1;
  renderTaskSel();
}

function renderTaskCard(c, t) {
  if (!c) return;
  const st = c.querySelector('.t-state');
  st.textContent = T_STATE[t.state] || t.state;
  st.className = 't-state ' + t.state;
  const cpu = t.cpu ?? 0;
  const g = c.querySelector('.t-gauge');
  g.querySelector('.g-val').style.strokeDasharray = `${Math.min(100, cpu).toFixed(1)} 100`;
  g.querySelector('b').textContent = t.cpu == null ? '–' : (cpu < 10 ? cpu.toFixed(1).replace('.', ',') : Math.round(cpu)) + '%';
  g.classList.toggle('hot', cpu >= 60);
  c.querySelector('.t-mem-v').textContent = fmtMem(t.mem);
  // γράφημα: 30 δείγματα (60″), κλίμακα τουλάχιστον 0–20%
  const h = tHist[t.id] || [];
  const max = Math.max(20, ...h) * 1.15;
  const pts = h.map((v, i) => [100 - (h.length - 1 - i) * (100 / (T_HIST - 1)), 30 - 30 * v / max]);
  if (pts.length > 1) {
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    c.querySelector('.line').setAttribute('d', line);
    c.querySelector('.area').setAttribute('d', `${line} L100 30 L${pts[0][0].toFixed(1)} 30 Z`);
  }
}

function renderTaskSel() {
  $$('.tcard').forEach((c, i) => {
    c.classList.toggle('sel', i === tIdx);
    c.classList.toggle('acting', i === tIdx && tAct >= 0);
    c.querySelectorAll('.sbtn').forEach((b, j) => b.classList.toggle('sel', i === tIdx && j === tAct));
  });
  const t = tList[tIdx];
  $('#t-foot').innerHTML = tAct >= 0
    ? '<b>↑/↓</b> ενέργεια · <b>Enter</b> εκτέλεση · <b>Esc</b> πίσω'
    : (t?.closable ? '<b>←/→</b> εφαρμογή · <b>↓</b> ενέργειες · ' : '<b>←/→</b> εφαρμογή · ') + '<b>Esc</b> κλείσιμο';
}

async function taskAction(act) {
  const t = tList[tIdx];
  const card = $$('.tcard')[tIdx];
  if (!t || !card) return;
  const btn = card.querySelectorAll('.sbtn')[tAct];
  if (btn) tap(btn);
  if (act === 'close') card.classList.add('gone');
  toast({ front: 'Μπροστά', restart: 'Επανεκκίνηση', close: 'Κλείσιμο' }[act] + ' · ' + t.name);
  tAct = -1;
  if (act === 'front') closeTasks();
  try {
    const d = await api('tasks', { id: t.id, action: act });
    if (tasksOpen) loadTasks(d);
  } catch { /* */ }
  if (tasksOpen) renderTaskSel();
}

function tasksKey(key) {
  const n = tList.length;
  const acts = tList[tIdx]?.closable ? T_ACTS.length : 0;
  switch (key) {
    case 'ArrowLeft': case 'ArrowRight':
      if (tAct < 0 && n) tIdx = Math.min(n - 1, Math.max(0, tIdx + (key === 'ArrowLeft' ? -1 : 1)));
      break;
    case 'ArrowDown':
      if (acts) tAct = Math.min(acts - 1, tAct + 1);
      break;
    case 'ArrowUp':
      if (tAct >= 0) tAct--;
      break;
    case 'Enter': case ' ':
      if (tAct >= 0) { taskAction(T_ACTS[tAct][0]); return true; }
      if (acts) tAct = 0;
      break;
    case 'Escape': case 'Backspace': case 'BrowserBack':
      if (tAct >= 0) tAct = -1; else closeTasks();
      break;
    default: return false;
  }
  renderTaskSel();
  return true;
}

function tasksClick(e) {
  const c = e.target.closest('.tcard');
  if (!c) { if (!e.target.closest('#tasks')) closeTasks(); return; }
  tIdx = $$('.tcard').indexOf(c);
  const b = e.target.closest('.sbtn');
  if (b) { tAct = T_ACTS.findIndex(a => a[0] === b.dataset.act); return taskAction(b.dataset.act); }
  tAct = tList[tIdx]?.closable ? 0 : -1;
  renderTaskSel();
}

// ---------------------------------------------------------------- σκηνές Cozy / Fireplace
// Τα πάνελ φεύγουν στα πλάγια, ο πυρήνας σβήνει και από πίσω ανάβει το τζάκι
// (βίντεο σε loop από το backend: /media/fireplace.mp4). Στο Cozy η κάρτα του
// Spotify μένει κάτω δεξιά (←/→ κομμάτι, Enter αναπαραγωγή)· στο Fireplace φεύγει
// κι αυτή, η μουσική σταματά και ακούγεται το τρίξιμο της φωτιάς. Η μουσική κάθε
// σκηνής (playlist ή παύση) είναι στο config/scenes.yaml και την κάνει το backend.
// Έξοδος: Back/Esc, Home (μετρητής στο /api/ui) ή όταν το μενού χάσει την εστίαση.
const FIRE_SRC = '/media/fireplace.mp4';
const SCENE_MODES = ['cozy', 'fireplace'];

function enterMode(m) {
  if (mode || launching || settingsOpen || tasksOpen) return;
  mode = m;
  cam.stop();
  const v = $('#fire-v');
  v.muted = m !== 'fireplace';
  v.src = FIRE_SRC;
  v.play().catch(() => {});
  api('scene', { id: m }).catch(() => {});   // Spotify κ.λπ. από το config/scenes.yaml
  if (m === 'cozy') { focus($('#music')); setMusicPart('controls'); }
  document.body.classList.add('mode', 'mode-' + m);
  setTimeout(syncScene, 900);       // η 3D σκηνή σταματά μόλις σβήσει
}

function exitMode() {
  if (!mode) return;
  document.body.classList.remove('mode', 'mode-' + mode);
  mode = null;
  const v = $('#fire-v');
  setTimeout(() => {                // μετά το σβήσιμο: ελευθερώνεται ο αποκωδικοποιητής
    if (mode) return;
    v.pause();
    v.removeAttribute('src');
    v.load();
  }, 900);
  focus($('#scenes'));
  syncScene();
  cam.sync();
}

function modeKey(key) {
  switch (key) {
    case 'Escape': case 'Backspace': case 'BrowserBack': exitMode(); return true;
    case 'ArrowLeft': case 'ArrowRight':
      if (mode === 'cozy') horizontal(key === 'ArrowLeft' ? -1 : 1);
      return true;
    case 'Enter': case ' ':
      if (mode === 'cozy') toggleMusic();
      return true;
    case 'ArrowUp': case 'ArrowDown': return true;
  }
  return false;
}

// ---------------------------------------------------------------- πλήκτρα
function enter() {
  if (isApp(focused)) return launch(focused);
  switch (focused?.id) {
    case 'cam': return launch(focused);
    case 'ac': $('#ac').classList.toggle('on'); return renderAC();
    case 'scenes': {
      const sc = $('[data-scene].active')?.dataset.scene;
      if (SCENE_MODES.includes(sc)) enterMode(sc);
      return;
    }
    case 'music': return musicPart === 'art' ? openSpotify() : toggleMusic();
    case 'sys': return openTasks();
  }
}

document.addEventListener('keydown', e => {
  wake();
  if (launching && e.key !== 'Escape') return;
  if (settingsOpen) {
    if (settingsKey(e.key)) e.preventDefault();
    return;
  }
  if (tasksOpen) {
    if (tasksKey(e.key)) e.preventDefault();
    return;
  }
  if (mode) {
    if (modeKey(e.key)) e.preventDefault();
    return;
  }
  switch (e.key) {
    case 'ArrowUp': moveVertical(-1); break;
    case 'ArrowDown': moveVertical(1); break;
    case 'ArrowLeft': horizontal(-1); break;
    case 'ArrowRight': horizontal(1); break;
    case 'Enter': case ' ': enter(); break;
    case 'Escape': case 'Backspace': case 'BrowserBack': restore(); break;
    default: return;
  }
  e.preventDefault();
});

// Ποντίκι: hover εστιάζει το widget (ή την εφαρμογή), κλικ ενεργοποιεί. Αγνοούμε
// το «ακίνητο» ποντίκι (mousemove χωρίς κίνηση), για να μην κλέβει την εστίαση.
let lastMouse = null;
document.addEventListener('mousemove', e => {
  if (settingsOpen || tasksOpen || mode) return;
  const p = `${e.screenX},${e.screenY}`;
  if (lastMouse === null || lastMouse === p) { lastMouse = p; return; }
  lastMouse = p;
  wake();
  const el = e.target.closest('.app') || e.target.closest('.focusable');
  if (el && el !== focused) focus(el);
});
document.addEventListener('click', e => {
  if (settingsOpen) return settingsClick(e);
  if (tasksOpen) return tasksClick(e);
  if (mode) return;
  const app = e.target.closest('.app');
  if (app) { focus(app); return enter(); }
  const sc = e.target.closest('[data-scene]');
  if (sc) { focus($('#scenes')); $$('[data-scene]').forEach(x => x.classList.toggle('active', x === sc)); return; }
  const el = e.target.closest('.focusable');
  if (el?.id === 'music') setMusicPart(e.target.closest('.art') ? 'art' : 'controls');
  if (el) { focus(el); enter(); }
});

// Όταν το μενού ξαναέρχεται μπροστά (Home): αντίστροφη μετάβαση.
function onShow() {
  if (active() && launching) restore();
  loadSpotify();
  syncScene();
  cam.sync();
}
document.addEventListener('visibilitychange', onShow);
addEventListener('focus', onShow);
// Σκηνή ανοιχτή: κλείνει μόνο αν το μενού μείνει χωρίς εστίαση >3 s (π.χ. άνοιξε
// εφαρμογή)· το Spotify «αρπάζει» την εστίαση για μια στιγμή όταν ξεκινά playlist.
addEventListener('blur', () => {
  syncScene(); cam.sync();
  if (mode) setTimeout(() => { if (mode && !active()) exitMode(); }, 3000);
});
addEventListener('resize', () => { layoutApps(); scene?.relayout(); syncInner(); });

// Αιτήματα από το κινητό: το κουμπί «Ρυθμίσεις» αυξάνει έναν μετρητή στο backend.
// Το Home (πλήκτρο ή κινητό) αυξάνει το «home»: κλείνει τις σκηνές Cozy/Fireplace.
let uiSeq = null, uiHome = null;
setInterval(async () => {
  if (!active()) return;
  try {
    const u = await (await fetch('/api/ui')).json();
    if (uiHome !== null && u.home !== uiHome) { wake(); exitMode(); }
    if (uiHome !== null && u.home !== uiHome && tasksOpen) closeTasks();
    if (uiSeq !== null && u.settings !== uiSeq && !settingsOpen) { wake(); exitMode(); closeTasks(); openSettings(); }
    uiSeq = u.settings;
    uiHome = u.home;
  } catch { /* */ }
}, 700);

// ---------------------------------------------------------------- εκκίνηση
paintIcons();
loadSpotify();
setInterval(loadSpotify, 2000);
setInterval(renderSpotProgress, 1000);
renderAC();
tick(); greet();
setInterval(tick, 1000);
setInterval(() => { greet(); renderSun(); }, 60000);
renderNamedays();
setInterval(renderNamedays, 10 * 60 * 1000);
loadWeather();
setInterval(loadWeather, 10 * 60 * 1000);
renderStatus();
setInterval(renderStatus, 4000);
setInterval(() => cam.sync(), 2000);

(async () => {
  try { await initScene(); } catch (e) {
    console.warn('χωρίς WebGL:', e);
    document.body.classList.add('no-gl');
  }
  syncScene();
  try {
    await loadApps();
    await initCam();
  } catch {
    setTimeout(() => location.reload(), 2000);
    return;
  }
  requestAnimationFrame(() => {
    document.body.classList.add('booted');
    document.body.classList.remove('booting');
    setTimeout(() => document.body.classList.add('ready'), 3200);
    // για δοκιμές: ?tasks=1 | 2 (με ενέργειες)
    if (params.get('tasks')) openTasks().then(() => { if (params.get('tasks') === '2') tasksKey('ArrowDown'); });
    // για δοκιμές: ?scene=cozy | fireplace
    if (SCENE_MODES.includes(params.get('scene'))) setTimeout(() => enterMode(params.get('scene')), 3500);
    // για δοκιμές: ?settings=1 | wifi | pw (κωδικός) | power (διάλογος)
    const sp = params.get('settings');
    if (sp) openSettings().then(async () => {
      if (sp === 'power') power('reboot');
      if (sp === 'wifi' || sp === 'pw') await openWifi();
      if (sp === 'pw') { sRow = 1; askPassword(sRows()[1]); pwInput.value = 'κωδικός'; }
    });
  });
})();
