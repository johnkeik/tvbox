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
function tick() {
  const now = new Date();
  $('#clock').textContent = now.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  $('#date').textContent = now.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
}
tick();
setInterval(tick, 1000);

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
  const v = $('#' + viewId);
  focus(remembered[viewId] && v.contains(remembered[viewId]) ? remembered[viewId] : $('.focusable', v));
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
    dialogDone = answer => {
      d.classList.remove('active');
      dialogDone = null;
      focus(d._prevFocus);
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
  if (el.classList.contains('tile')) return launch(el);
  if (el.dataset.ssid !== undefined) return connectWifi(el);
  switch (el.dataset.action) {
    case 'volume': return api('volume', { mute: 'toggle' }).then(renderVolume);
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
  switch (k) {
    case 'ArrowUp': move('up'); break;
    case 'ArrowDown': move('down'); break;
    case 'ArrowLeft': onVolume ? volume(-5) : move('left'); break;
    case 'ArrowRight': onVolume ? volume(5) : move('right'); break;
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

loadApps().catch(() => setTimeout(() => location.reload(), 2000));
