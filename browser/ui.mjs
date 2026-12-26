import { DEFAULTS, HOLES, SITE, VERSION, addressText, disagreement, endingOf, fits, followLink, goodAddon, goodSearch, goodSource, isHandle, localSite, makeReader, olderSites, openAddress, openWith, packPage, parseAddress, provePayTo, readNews, siteFiles, withIndex } from './app.mjs';
import { qrCode } from './qr.mjs';
import { VIEWERS } from './viewers.mjs';

/** A viewer that shows inscriptions may forbid them to ask anybody anything. Then no name can open, and that is worth saying. */
let walled = false;
document.addEventListener('securitypolicyviolation', (e) => (walled ||= e.effectiveDirective === 'connect-src'));

const $ = (id) => document.getElementById(id);
/** This page exactly as it was inscribed, so anyone can keep a copy that works from a disk. */
const SELF = `<!doctype html>\n${document.documentElement.outerHTML}`;
const PUBLIC = 'https://doginals.lol/browser';

const ICONS = {
  out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  back: 'M15 5l-7 7 7 7', forward: 'M9 5l7 7-7 7', reload: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6', stop: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14',
  star: 'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 8h2.7a4 4 0 0 1 0 8H9.5zM8 12h4', save: 'M12 4v11M8 11l4 4 4-4M5 20h14',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', folder: 'M3 6h6l2 2h10v11H3z', gear: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1',
  pages: 'M7 3h8l4 4v14H7zM15 3v4h4', up: 'M12 20V8M7 12l5-5 5 5M5 4h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', quiet: 'M4 10h16M7 10l1.5-5h7L17 10M4.5 16a3 3 0 1 0 6 0 3 3 0 0 0-6 0M13.5 16a3 3 0 1 0 6 0 3 3 0 0 0-6 0M10.5 16h3', voice: 'M4 10v4h4l5 4V6l-5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', undo: 'M4 9h10a6 6 0 0 1 0 12h-3M8 5L4 9l4 4',
};
const NS = 'http://www.w3.org/2000/svg';
function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  const path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
/** el('p.soft', 'text', child…): text is always text, never markup. */
function el(what, ...inside) {
  const [tag, ...classes] = what.split('.');
  const e = document.createElement(tag);
  if (classes.length) e.className = classes.join(' ');
  if (tag === 'button') e.type = 'button';
  e.append(...inside.filter(Boolean));
  return e;
}
const button = (what, run, ...inside) => Object.assign(el(`button${what}`, ...inside), { onclick: run });
for (const b of document.querySelectorAll('[data-icon]')) b.append(icon(b.dataset.icon));

// ---------- what this copy remembers ----------

/** Opened from a sandbox there is no storage. Then the name of this window holds it, which lasts as long as the tab. */
const disk = (() => {
  try {
    localStorage.setItem('doge-browser', '1');
    return localStorage;
  } catch {
    return null;
  }
})();
const memory = (() => {
  // Whoever opens this page can give its window a name. After a reload it is ours; before that it could be a trap.
  if (!disk && performance.getEntriesByType('navigation')[0]?.type !== 'reload') window.name = '';
  try {
    return JSON.parse(window.name) ?? {};
  } catch {
    return {};
  }
})();
const store = {
  get(key, otherwise) {
    try {
      return JSON.parse(disk ? disk.getItem(`doge-browser ${key}`) : (memory[key] ?? null)) ?? otherwise;
    } catch {
      return otherwise;
    }
  },
  set(key, value) {
    const text = JSON.stringify(value);
    try {
      if (disk) disk.setItem(`doge-browser ${key}`, text);
      else {
        memory[key] = text;
        window.name = JSON.stringify(memory);
      }
    } catch {
      toast('This browser has no room left to remember that.');
    }
  },
  keys: () => (disk ? Object.keys(disk).filter((k) => k.startsWith('doge-browser ')).map((k) => k.slice(13)) : Object.keys(memory)),
  drop(key) {
    if (disk) disk.removeItem(`doge-browser ${key}`);
    else {
      delete memory[key];
      window.name = JSON.stringify(memory);
    }
  },
};
// What is kept here may be damaged, or written by another page on the same disk. Whatever does not fit is left out, so
// this file always starts.
const listOf = (v) => (Array.isArray(v) ? v : []);
const placesIn = (v) => listOf(v).filter((f) => typeof f?.to === 'string' && parseAddress(f.to))
  .map((f) => ({ to: f.to, title: String(f.title ?? ''), icon: /^data:image\//.test(f.icon) ? f.icon : '', ...(Number(f.at) && { at: Number(f.at) }) }));
const settingsIn = (v) => ({
  theme: ['light', 'dark'].includes(v?.theme) ? v.theme : '',
  start: typeof v?.start === 'string' && parseAddress(v.start) ? v.start : '',
  search: goodSearch(v?.search) ? v.search : '',
  history: v?.history !== false,
  tabs: v?.tabs !== false,
});
const sourcesIn = (v) => Object.fromEntries(Object.entries(DEFAULTS).map(([k, urls]) => {
  const good = listOf(v?.[k]).filter((u) => goodSource(k, u));
  return [k, good.length ? good : urls];
}));
let settings = settingsIn(store.get('settings'));
let favorites = placesIn(store.get('favorites'));
let visited = placesIn(store.get('history'));
let addons = listOf(store.get('addons')).map(goodAddon).filter(Boolean);
const zoomOf = (key) => Math.min(3, Math.max(0.3, Number(store.get('zoom', {})?.[key]) || 1));
const keepSettings = () => {
  store.set('settings', settings);
  document.documentElement.dataset.theme = settings.theme;
};
document.documentElement.dataset.theme = settings.theme;

/** Transactions seen before, so a site opens at once the next time, also without a connection to an explorer. */
const shelf = (() => {
  let db;
  try {
    db = new Promise((done, fail) => {
      const open = indexedDB.open('doge-browser', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('tx');
      open.onsuccess = () => done(open.result);
      open.onerror = () => fail(open.error);
    });
    db.catch(() => undefined);
  } catch {
    return null;
  }
  const act = async (mode, run) => {
    const s = (await db).transaction('tx', mode).objectStore('tx');
    return new Promise((done, fail) => {
      const r = run(s);
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    });
  };
  return { get: (id) => act('readonly', (s) => s.get(id)), put: (id, hex) => void act('readwrite', (s) => s.put(hex, id)).catch(() => undefined), clear: () => act('readwrite', (s) => s.clear()) };
})();

const sources = sourcesIn(store.get('sources'));
const newReader = (keep = shelf) => makeReader(sources, (...a) => fetch(...a), keep);
let reader = newReader();
/** For private tabs: nothing it reads is kept on this device. */
let hushed = newReader(null);
const readerOf = (tab) => (tab.quiet ? hushed : reader);

// A site must not move its frame to a server and take along what somebody typed. Frames inherit this rule.
document.head.append(Object.assign(document.createElement('meta'), {
  httpEquiv: 'Content-Security-Policy',
  content: `frame-src blob: data: ${sources.content.map((u) => u.replace(/\{id\}.*$/, '')).join(' ')}; object-src 'none'; form-action 'none'; base-uri ${SITE}`,
}));

// ---------- tabs ----------

/** A tab: { stack, at, box, ... }. A step in its stack is { to } for an address, or { page } for one of our own. */
const tabs = [];
const closed = [];
let active = null;
const step = (tab = active) => tab.stack[tab.at];
const PAGE_NAMES = { home: 'New tab', history: 'History', settings: 'Settings', source: 'Page source', disk: 'Your files' };
const nameOf = (tab) => tab.title || step(tab).to || PAGE_NAMES[step(tab).page];

function newTab(to = settings.start, { show = true, quiet = false } = {}) {
  const tab = { quiet, stack: [to ? { to } : { page: 'home' }], at: 0, box: el('div.view'), turn: 0, proof: [], state: 'none', title: '', icon: '' };
  tab.box.hidden = true;
  tabs.splice(active ? tabs.indexOf(active) + 1 : tabs.length, 0, tab);
  $('stage').append(tab.box);
  if (show) select(tab);
  else drawTabs();
  return tab;
}
function select(tab) {
  if (active) active.box.hidden = true;
  active = tab;
  tab.box.hidden = false;
  if (!tab.turn) void load(tab);
  putHash(false);
  drawBar();
  if (step().page === 'home' && matchMedia('(min-width:641px)').matches) $('address').focus();
}
function closeTab(tab) {
  const i = tabs.indexOf(tab);
  if (step(tab).to && !tab.quiet) closed.push(step(tab).to);
  tab.turn = -1;
  tab.box.remove();
  tabs.splice(i, 1);
  if (tab !== active) return drawTabs();
  active = null;
  if (tabs.length) select(tabs[Math.min(i, tabs.length - 1)]);
  else newTab('');
}
const reopen = () => closed.length && newTab(closed.pop());

function go(tab, next, { push = true } = {}) {
  tab.stack.length = tab.at + 1;
  if (JSON.stringify(step(tab)) !== JSON.stringify(next)) tab.at = tab.stack.push(next) - 1;
  if (tab === active) putHash(push);
  void load(tab);
}
function move(tab, by) {
  if (!tab.stack[tab.at + by]) return;
  tab.at += by;
  putHash(false);
  void load(tab);
}

/** The address of this page names the site that is open, so it can be shared, and its back button works. */
const shownTo = (tab) => (tab.quiet ? '' : (step(tab).to ?? ''));
const hashOf = (tab) => (step(tab).to ? encodeURI(step(tab).to).replaceAll('#', '%23').replaceAll('?', '%3F') : '');
const readHash = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return location.hash.slice(1);
  }
};
function putHash(push) {
  if (readHash() === shownTo(active)) return;
  // A private tab leaves the address out, because the browser around this one remembers addresses.
  if (push && !active.quiet) location.hash = hashOf(active);
  else {
    try {
      history.replaceState(null, '', active.quiet ? '#' : `#${hashOf(active)}`);
    } catch {
      location.hash = active.quiet ? '' : hashOf(active);
    }
  }
}
addEventListener('hashchange', () => {
  const to = readHash();
  if (to === shownTo(active)) return;
  for (const by of [-1, 1]) if ((active.stack[active.at + by]?.to ?? '') === to && active.stack[active.at + by]) return move(active, by);
  go(active, to ? { to } : { page: 'home' }, { push: false });
});

function mark(tab, size = '') {
  if (tab.icon) return Object.assign(el('img.fav'), { src: tab.icon, alt: '' });
  if (size) return el('span.letter', [...String(nameOf(tab)).replace(/^@/, '')][0]?.toUpperCase() ?? 'Ð');
  const i = icon(tab.quiet ? 'quiet' : step(tab).to ? 'globe' : 'star');
  i.classList.add('fav');
  return i;
}
function drawTabs() {
  $('tabs').hidden = tabs.length < 2;
  $('count').firstElementChild.textContent = tabs.length;
  $('tabs').replaceChildren(...tabs.map((tab) => {
    const pick = button('', () => select(tab), mark(tab), el('span', nameOf(tab)));
    pick.setAttribute('role', 'tab');
    pick.setAttribute('aria-selected', String(tab === active));
    const x = button('.x', () => closeTab(tab), icon('stop'));
    x.setAttribute('aria-label', `Close ${nameOf(tab)}`);
    const t = el(tab === active ? 'div.tab.on' : 'div.tab', pick, x);
    t.onauxclick = (e) => e.button === 1 && closeTab(tab);
    return t;
  }));
  $('tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (settings.tabs) store.set('tabs', { open: tabs.filter((t) => !t.quiet).map((t) => step(t).to ?? ''), at: tabs.filter((t) => !t.quiet).indexOf(active) });
}
const SHIELD = { good: ['lock', 'Checked against the chain'], part: ['lock', 'Partly checked'], wrong: ['warn', 'Stopped'], none: ['globe', 'Nothing to check'] };
function drawBar() {
  const { to } = step();
  if (document.activeElement !== $('address') || to) $('address').value = to ?? '';
  $('back').disabled = !active.at;
  $('forward').disabled = active.at === active.stack.length - 1;
  $('reload').replaceChildren(icon(active.busy ? 'stop' : 'reload'));
  $('reload').setAttribute('aria-label', active.busy ? 'Stop' : 'Reload');
  const [sign, words] = SHIELD[active.state];
  $('shield').className = `tool ${active.state}`;
  $('shield').replaceChildren(icon(sign), active.state === 'wrong' ? words : '');
  $('shield').title = words;
  $('shield').setAttribute('aria-label', `${words}. Show how.`);
  const loved = favorites.some((f) => f.to === to);
  $('star').hidden = !to;
  $('web').hidden = !active.result?.website;
  $('star').classList.toggle('on', loved);
  $('star').setAttribute('aria-label', loved ? 'Remove from favorites' : 'Add to favorites');
  const bar = $('load');
  if (active.busy) bar.className = 'on';
  else if (bar.className === 'on') {
    bar.className = 'done';
    setTimeout(() => bar.className === 'done' && (bar.className = ''), 500);
  }
  const { note } = active;
  $('note').hidden = !note;
  if (note) {
    $('note').className = note.bad ? 'bad' : '';
    $('note').replaceChildren(el('p', note.text), note.more && button('.btn.main', () => {
      active.note = null;
      note.then?.();
      note.more[1]();
      drawBar();
    }, note.more[0]) || '', button('.btn', () => {
      active.note = null;
      note.then?.();
      drawBar();
    }, 'OK'));
  }
  document.title = active.quiet ? 'Private tab' : to ? (active.title ? `${active.title} · ${to}` : to) : active.title || 'Doge browser';
  drawTabs();
}

// ---------- showing things ----------

function show(tab, node) {
  tab.frame = node.tagName === 'IFRAME' ? node : null;
  tab.waiting = false;
  // Before the page runs, because it may never let this code run again.
  if (tab === active) beat();
  tab.box.replaceChildren(node);
  tab.box.scrollTop = 0;
}
const message = (tab, title, ...rest) => show(tab, el('div.page.message', el('h1', title), ...rest.map((r) => (typeof r === 'string' ? el('p', r) : r))));
function frame(html, name, zoom = 1) {
  const f = document.createElement('iframe');
  // An origin of its own: the site cannot reach this page, its settings, or any wallet, and cannot open windows.
  f.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock');
  f.setAttribute('allow', 'autoplay; fullscreen; gamepad; clipboard-write');
  f.referrerPolicy = 'no-referrer';
  f.title = name;
  if (zoom !== 1) f.style.zoom = zoom;
  f.srcdoc = html;
  return f;
}
function save(bytes, type, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const isPage = (type) => /html|svg/i.test(type);
/** A file that is not a web page: a picture, a sound, a text. */
function plain(file, tab = null) {
  const type = file.type.split(';')[0];
  const [kind] = type.split('/');
  const url = URL.createObjectURL(new Blob([file.bytes], { type }));
  if (kind === 'image' || kind === 'video' || kind === 'audio') {
    return Object.assign(el(`${kind === 'image' ? 'img' : kind}.media`), { src: url, controls: true, loop: kind === 'video', alt: 'The inscription' });
  }
  if (type === 'application/pdf') return Object.assign(document.createElement('iframe'), { src: url, title: 'PDF' });
  if (kind === 'text' || /json|javascript/i.test(type)) {
    let text = new TextDecoder().decode(file.bytes);
    try {
      if (/json/i.test(type) || /^\s*[{[]/.test(text)) text = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // Shown as it is.
    }
    return el('pre', text);
  }
  const can = tab ? addons.filter((a) => fits(a, type)) : [];
  return el('div.page.message', el('h1', 'This is a file, not a page'), el('p', `${type || 'Unknown kind'}, ${file.bytes.length.toLocaleString()} bytes.`),
    !can.length && el('p.soft', 'An add-on can open it. You can add one in Settings.'),
    el('div.row', ...can.map((a) => button('.btn.main', () => go(tab, { to: openWith(a, file.id) }), `Open with ${a.title}`)), button('.btn', () => save(file.bytes, type, `${file.id}.${endingOf(type)}`), 'Save the file')));
}

const SIGNS = { true: ['✓', 'Proved'], null: ['–', 'Not checked'], false: ['✕', 'Wrong'] };
function filesLine(files) {
  const count = (state) => files.filter((f) => f.checked === state).length;
  const [all, wrong, start] = [count('all'), count('wrong'), count('start')];
  if (count('disk')) return { ok: null, text: 'These files are on your own device. Nothing is on the chain yet.' };
  if (wrong) return { ok: false, text: 'A file does not match the chain. The host sent something else.' };
  if (all === files.length) return { ok: true, text: `${all === 1 ? 'The file on this page is' : `All ${all} files on this page are`} exactly what the chain holds.` };
  const rest = files.length - all;
  const why = start === rest ? 'too big for one transaction, so only the start is checked so far' : 'not checked against the chain';
  return { ok: null, text: `${all ? `${all} of ${files.length} files are proved. ` : ''}${rest === 1 ? 'One file is' : `${rest} files are`} ${why}.` };
}
/** Everything that was checked about the page in a tab, for the shield. */
function report(tab) {
  const { result, used, usesHost } = tab;
  if (!result) return;
  const lines = [];
  for (const { name, lines: proof } of result.proofs ?? []) {
    if (result.proofs.length > 1) lines.push({ who: name });
    lines.push(...proof);
  }
  if (result.record?.pending) lines.push({ ok: null, text: 'This name was taken minutes ago. For about half an hour somebody who paid for it earlier can still win it.' });
  if (tab.coin === true) lines.push({ ok: null, text: 'The coin that carries this name has moved since, says an explorer. The name was just sold or sent, or the index shows an old holder.' });
  if (tab.coin === false) lines.push({ ok: true, text: 'That coin has not moved since, says an explorer that is not the index.' });
  const files = [...used.values()];
  if (files.length) lines.push(filesLine(files));
  if (usesHost) lines.push({ ok: null, text: 'This page loads more by itself while it runs. That part comes from the content host and is not checked.' });
  const states = [...lines.filter((l) => !l.who).map((l) => l.ok), ...(result.said?.[0]?.old ? [null] : [])];
  const hosts = [...new Set((result.said ?? []).map((s) => s.from))];
  const wanted = (isHandle(result.name ?? '') ? sources.handle : sources.index).length;
  const old = result.said?.[0]?.old;
  if (old) lines.push({ ok: null, text: `No index answered. This is what ${hosts.join(' and ')} said on ${new Date(old).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.` });
  else if (hosts.length > 1) lines.push({ ok: true, text: `${hosts.length} indexes agree: ${hosts.join(', ')}.` });
  else if (hosts.length && wanted > 1) lines.push({ ok: null, text: `Only ${hosts[0]} answered. The other ${wanted > 2 ? 'indexes' : 'index'} did not, so nobody checked it for something it hides.` });
  else if (hosts.length) {
    lines.push({ ok: null, text: `Only one index was asked: ${hosts[0]}. It can’t forge the holder’s signature, but it could hide an earlier claim of this name, a newer record or a sale. In Settings you can add an index run by somebody else to catch that.` });
  }
  tab.proof = lines;
  tab.state = !lines.length ? 'none' : states.includes(false) ? 'wrong' : states.length && states.every((s) => s === true) ? 'good' : 'part';
  if (tab === active) {
    drawBar();
    if ($('sheet').dataset.kind === 'shield') openSheet('shield');
  }
}

// ---------- opening ----------

const HELLO = ['Such loading', 'Very chain', 'Much fetch', 'So decentral'];
async function load(tab, { choose = 0 } = {}) {
  const mine = (tab.turn = Math.abs(tab.turn) + 1);
  const now = () => tab.turn === mine;
  const here = step(tab);
  globalThis.speechSynthesis?.cancel();
  if (tab.held) {
    tab.held = false;
    message(tab, 'This page was open when the browser stopped', `${here.to} may have been the reason, so it waits for you this time.`,
      el('div.row', button('.btn.main', () => load(tab), 'Open it anyway'), button('.btn', () => go(tab, { page: 'home' }), 'Go to the start page')));
    return;
  }
  Object.assign(tab, { now, busy: true, note: null, proof: [], state: 'none', result: null, used: new Map(), usesHost: false, coin: null, log: [], pages: [], page: null, here: null, title: '', icon: '' });
  if (tab === active) drawBar();
  const wait = setTimeout(() => {
    if (!now() || tab.box.firstChild) return;
    message(tab, `${HELLO[mine % HELLO.length]}…`);
    tab.waiting = true;
  }, 400);
  try {
    if (here.page) await ownPage(tab, here, now);
    else await visit(tab, here, now, choose);
  } catch (e) {
    // The browser says that it blocked something just after the request failed.
    await new Promise((done) => setTimeout(done, 60));
    if (now()) (walled ? lockedIn : couldNot)(tab, e);
  }
  clearTimeout(wait);
  if (!now()) return;
  tab.busy = false;
  if (here.to) remember(tab, here.to);
  if (tab === active) drawBar();
  else drawTabs();
  void proveRest(tab, now);
  void watchCoin(tab, now);
}
function stop(tab) {
  tab.turn++;
  tab.busy = false;
  if (!tab.box.firstChild || tab.waiting) message(tab, 'Stopped', button('.btn.main', () => load(tab), 'Try again'));
  drawBar();
}

const couldNot = (tab, e) => message(tab, 'That did not open', e.message, button('.btn.main', () => load(tab), 'Try again'));
const lockedIn = (tab) => {
  const link = `${PUBLIC}#${hashOf(tab)}`;
  message(tab, 'This viewer keeps the browser locked in', 'It shows the inscription, but does not let it ask anybody about names. The browser itself is fine. It works from here:',
    el('p', outside(link)), el('div.row', button('.btn.main', () => copy(link), 'Copy the link'), keepACopy()),
    el('p'), el('p.soft', 'A copy on your own disk works too.'));
};
const keepACopy = () => button('.btn', () => save(SELF, 'text/html', 'doge-browser.html'), 'Keep a copy of this browser');

async function visit(tab, { to }, now, choose) {
  const from = readerOf(tab);
  const address = parseAddress(to);
  if (!address) {
    return message(tab, 'That is not a Doge name', 'A name has a dot in it, like wizard.dog, or starts with @. You can also paste the id of an inscription.');
  }
  tab.here = address;
  const result = await openAddress(address, from, choose);
  if (!now()) return;
  tab.result = result;
  if (result.kind === 'disagree') return askWhich(tab, result);
  if (result.twins.length) {
    tab.note = { bad: true, text: `Careful: ${result.twins.length === 1 ? 'another name looks' : `${result.twins.length} other names look`} exactly like ${result.record?.parent ?? result.name} and may belong to somebody else. Copy the name from a place you trust.` };
  }
  if (result.wrong) {
    report(tab);
    return message(tab, 'Stopped: this does not add up', 'What the index said about this name does not match the chain, so its site is not shown.', button('.btn.main', () => openSheet('shield'), 'See what was wrong'));
  }
  await draw(tab, address, now);
}

function askWhich(tab, { name, said }) {
  message(tab, `The indexes disagree about ${name}`, 'One of them is behind, or is hiding something. The earliest valid claim is the real one.', ...said.map((s, i) => el('div.drop', el('b', s.from), el('p.soft', s.record ? `Held by ${s.record.owner}, claimed in ${s.record.claim.slice(0, 12)}…` : 'Says nobody holds it.'), button('.btn', () => load(tab, { choose: i + 1 }), `Open what ${s.from} says`))));
}

const outside = (url, text) => Object.assign(el('a', text ?? url), { href: url, target: '_blank', rel: 'noopener noreferrer' });
async function draw(tab, address, now) {
  const { result } = tab;
  if (result.from && result.from !== result.name) tab.via = result.from;
  else tab.via = '';
  if (result.kind === 'unregistered') {
    report(tab);
    const website = !isHandle(result.name) && /\.(com|org|net|io|co|gov|edu|xyz|info|app|dev|lol|uk|de|fr)$/i.test(result.name);
    return message(tab, `Nobody holds ${result.name}`, `It is free, as far as ${[...new Set(result.said.map((s) => s.from))].join(' and ')} can tell. Whoever inscribes the name first, as plain text and nothing else, holds it.`, website && el('p', 'Looking for the ordinary website? ', outside(`https://${result.name}${address.path}`)));
  }
  if (result.kind === 'no-subname') {
    report(tab);
    return message(tab, `${result.parent} has no ${result.name}`, `Only whoever holds ${result.parent} can make it, and they did not. It is not free to claim.`, button('.btn.main', () => go(tab, { to: result.parent }), `Open ${result.parent}`));
  }
  if (result.kind === 'link') {
    report(tab);
    return message(tab, `${result.name} points to an ordinary website`, 'That site is not on the chain, so nothing on it can be checked here.', el('p', outside(result.url, `Continue to ${result.url}`)));
  }
  if (result.kind === 'profile') {
    report(tab);
    return show(tab, await profile(tab));
  }
  if (!result.id) {
    report(tab);
    return message(tab, 'This site has no such page', address.path, button('.btn.main', () => go(tab, { to: result.name ?? address.id }), 'Go to its front page'));
  }
  const reader = readerOf(tab);
  const file = await reader.file(result.id);
  tab.used.set(result.id, file);
  // The lists of pages count too: they say which files these are.
  const seen = (id) => void reader.file(id).then((f) => tab.used.set(id, f), () => undefined);
  result.maps.forEach(seen);
  const { fileAt, pages } = await siteFiles(result.site, reader, seen);
  tab.pages = pages;
  const node = (await viewer(tab, file, `/content/${file.id}`, address, { fileAt, reader })) ?? plain(file, tab);
  if (!now()) return;
  report(tab);
  show(tab, node);
  if (tab.frame && !store.get('warned')) tab.note ??= { text: 'Sites here are made by whoever holds the name, not by this browser. What you type can leave through a link you click. Never type wallet words, keys or passwords into one.', then: () => store.set('warned', true) };
}

/** A web page as it is, and a file that one of our viewers can open inside that viewer. */
function viewer(tab, file, ref, address, from) {
  if (isPage(file.type)) return framed(tab, file, address, from);
  const own = VIEWERS.find((v) => fits(v, file.type));
  return own ? framed(tab, { type: 'text/html', bytes: new TextEncoder().encode(own.page(ref)) }, address, from) : null;
}
const savedKey = (tab) => {
  const r = tab.result?.record;
  // A new holder of the name starts empty, like the name's records do.
  return `site ${tab.here.id ?? `${tab.here.name} ${r?.claim ?? ''} ${r?.owner ?? ''}`}`;
};
async function framed(tab, file, address, { fileAt, reader: from }) {
  let html = new TextDecoder().decode(file.bytes);
  if (/svg/i.test(file.type)) html = `<!doctype html><style>html,body{margin:0;height:100%}body>svg{display:block;width:100%;height:100%}</style>${html.replace(/^[\s\S]*?(?=<svg)/i, '')}`;
  const page = await packPage(html, address, {
    fileAt,
    reader: from,
    contentHost: sources.content[0],
    used: tab.used,
    parse: (h) => new DOMParser().parseFromString(h, 'text/html'),
    saved: tab.quiet ? {} : step(tab).to ? store.get(savedKey(tab), {}) : (step(tab).site?.saved ?? {}),
  });
  Object.assign(tab, { page, source: html, title: page.title, icon: page.icon });
  return frame(page.html, page.title || address.name || 'Inscription', zoomOf(address.name ?? address.id));
}

/** The site is on screen. Now follow its big files to the end, one at a time. */
async function proveRest(tab, now) {
  if (tab.proving === tab.turn) return;
  tab.proving = tab.turn;
  const tried = new Set();
  for (;;) {
    const [id] = [...tab.used].find(([key, f]) => f.checked === 'start' && !tried.has(key)) ?? [];
    if (!id) break;
    tried.add(id);
    const fine = await readerOf(tab).proveWhole(id).catch(() => null);
    if (!now()) return;
    if (fine === null) continue;
    report(tab);
    if (!fine) return message(tab, 'Stopped: a file does not match the chain', 'The host sent a different file from the one inscribed, so this page was closed.');
  }
  tab.proving = 0;
}
/** Every signature stays right after a sale. So somebody who is not the index is asked whether the name's coin moved. */
async function watchCoin(tab, now) {
  const { record, said, wrong } = tab.result ?? {};
  if (!record || wrong || said?.[0]?.old) return;
  const [txid, vout] = String(record.satpoint).split(':');
  const moved = await readerOf(tab).spent(txid, Number(vout));
  if (!now() || moved === null) return;
  tab.coin = moved;
  if (moved) tab.note = { bad: true, text: `${tab.result.name} has just moved, or the index shows an old holder. Don’t trust this page with anything yet.` };
  report(tab);
}

/** A name without a site still has a face: what its holder wrote on it. */
async function profile(tab) {
  const { result } = tab;
  const r = result.record.records;
  const box = el('div.page.message');
  if (/^[0-9a-f]{64}i\d+$/.test(r.avatar ?? '')) {
    const f = await readerOf(tab).file(r.avatar).catch(() => null);
    if (f && /^image\//.test(f.type)) {
      tab.used.set(r.avatar, f);
      const img = plain(f);
      img.style = 'width:112px;height:112px;object-fit:cover;border-radius:24px;margin:0 0 16px;display:block';
      box.append(img);
      report(tab);
    }
  }
  box.append(el('h1', result.name), el('p', r.content || 'This name has no site yet.'));
  const { parent } = result.record;
  if (parent) box.append(el('p.soft', `This is a part of ${parent}. Whoever holds ${parent} wrote it, and can change or remove it.`));
  const facts = { [parent ? `Holder of ${parent}` : 'Holder']: result.record.owner, Lightning: r.lightning, Nostr: r.nostr, ...(r.txt && typeof r.txt === 'object' ? r.txt : {}) };
  for (const [k, v] of Object.entries(facts)) if (typeof v === 'string' && v) box.append(el('div.fact', el('span', k), el('code', v)));
  if (!parent || r.address) box.append(el('p'), button('.btn.main', () => openSheet('pay'), `Send DOGE to ${result.name}`));
  return box;
}

function remember(tab, to) {
  const known = !tab.quiet && favorites.find((f) => f.to === to);
  const face = tab.icon.length < 8_000 ? tab.icon : '';
  if (known && tab.title && (known.title !== tab.title || known.icon !== face)) {
    Object.assign(known, { title: tab.title, icon: face });
    store.set('favorites', favorites);
  }
  if (tab.quiet || !settings.history || !tab.result || ['unregistered', 'no-subname', 'disagree'].includes(tab.result.kind)) return;
  visited = [{ to, title: tab.title, at: Date.now() }, ...visited.filter((v) => v.to !== to)].slice(0, 400);
  store.set('history', visited);
}

// ---------- our own pages ----------

const tile = ({ to, title, icon: face, about }) => button('.tile', (e) => (e.ctrlKey || e.metaKey ? newTab(to, { show: false }) : go(active, { to })), mark({ icon: face, title: to, stack: [{ to }], at: 0 }, 'big'), el('div', el('b', title || to), (about || title) && el('small', about || to)));
const short = (list, many) => list.slice(0, many).map(tile);
async function ownPage(tab, here, now) {
  if (here.page === 'home') {
    const places = el('div.tiles', tile({ to: 'wizard.dog', about: 'The first site on a name' }));
    if (tab.quiet) {
      return show(tab, el('div.page.message', el('h1', 'Private tab'), el('p', 'Nothing you open here is kept on this device: no history, no saved files, nothing a site wants to remember.'),
        el('p.soft', 'Whoever you ask still sees the question: the index hears the name, and explorers hear which transactions you read. Running your own node keeps that with you too.')));
    }
    const page = el('div.page',
      el('div.hero', shibe(), el('div', el('h1', 'The web, on Dogecoin'), el('p.soft', 'Type a Doge name, an @handle or an inscription id. Sites come from the chain and are checked here, on your device.'))),
      favorites.length && el('h2', 'Favorites'), favorites.length && el('div.tiles', ...short(favorites, 24)),
      el('h2', 'Places to visit'), places,
      visited.length && el('h2', 'Recent'), visited.length && el('div.tiles', ...short(visited, 8)),
      el('div.drop', el('p', el('b', 'Made a site?'), ' Drop its folder here to see it the way visitors will, before you inscribe anything. It never leaves your device.'), el('div.row', button('.btn', () => pickFiles(true), 'Choose a folder'), button('.btn', () => pickFiles(false), 'Choose a file'))),
      el('h2', 'Yours to keep'),
      el('p.soft', disk ? 'This whole browser is one file. Favorites and history stay on this device.' : 'This whole browser is one file. This copy can’t remember favorites after you close it. A copy on your own disk can.'),
      el('div.row', keepACopy()));
    show(tab, page);
    void news(places, now);
  } else if (here.page === 'history') {
    show(tab, el('div.page', el('h1', 'History'), !visited.length && el('p.soft', 'Nothing yet.'),
      el('ul.list', ...visited.map((v) => el('li', button('', () => go(tab, { to: v.to }), el('span', v.title || v.to), v.title && el('span.soft', v.to), el('time', new Date(v.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })))))),
      visited.length && el('p'), visited.length && button('.btn', () => {
        store.set('history', (visited = []));
        void load(tab);
      }, 'Clear history')));
  } else if (here.page === 'settings') show(tab, settingsPage(tab));
  else if (here.page === 'source') show(tab, el('pre', here.text));
  else if (here.page === 'disk') {
    const site = here.site;
    tab.here = { name: 'your-files', path: here.path };
    tab.result = { said: [], proofs: [] };
    tab.pages = site.pages;
    const id = (await site.fileAt(here.path)) ?? (await site.fileAt('/404'));
    if (!id) return message(tab, 'Your site has no such page', here.path, 'A site needs an index.html for its front page.');
    const file = await site.reader.file(id);
    tab.used.set(id, file);
    const node = (await viewer(tab, file, here.path, tab.here, site)) ?? plain(file);
    if (!now()) return;
    tab.title ||= 'Your files';
    report(tab);
    show(tab, node);
  }
}

function shibe() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  for (const [d, fill] of [
    ['M14 10 L40 25 L18 52Z M86 10 L60 25 L82 52Z', '#d9952f'], ['M19 18 L34 27 L21 42Z M81 18 L66 27 L79 42Z', '#7a4a1c'],
    ['M50 20C25 20 12 38 12 58 12 80 30 92 50 92 70 92 88 80 88 58 88 38 75 20 50 20Z', '#e9ab44'],
    ['M50 50C40 50 36 56 24 58 18 60 22 84 50 88 78 84 82 60 76 58 64 56 60 50 50 50Z M30 38a7 4 -15 1 0 12-2 7 4 -15 1 0-12 2Z M70 38a7 4 15 1 1-12-2 7 4 15 1 1 12 2Z', '#fdf3dc'],
    ['M33 46a5 5.5 0 1 0 10 0 5 5.5 0 1 0-10 0Z M57 46a5 5.5 0 1 0 10 0 5 5.5 0 1 0-10 0Z M43 60C43 56 57 56 57 60 57 64 52 67 50 67 48 67 43 64 43 60Z', '#2a2015'],
    ['M39 43.5a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0Z M63 43.5a1.7 1.7 0 1 0 3.4 0 1.7 1.7 0 1 0-3.4 0Z', '#fff'],
  ]) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', fill);
    svg.append(p);
  }
  const smile = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ d: 'M50 67v5M50 72c-3 6-11 6-14 1M50 72c3 6 11 6 14 1', fill: 'none', stroke: '#2a2015', 'stroke-width': 2.4, 'stroke-linecap': 'round' })) smile.setAttribute(k, v);
  svg.append(smile);
  return svg;
}

/** Newer places and newer versions come from a name, signed by its holder, so this file never has to change for them. */
let fresh = null;
let offers = [];
const lacks = (o) => Object.keys(HOLES).some((k) => o[k] && !sources[k].includes(o[k])) || (o.addon && !addons.some((a) => a.id === o.addon.id)) || (o.search && o.search !== settings.search);
async function news(places, now) {
  try {
    const said = await readNews(reader);
    if (!said) return;
    if (said.places.length && now()) places.replaceChildren(...said.places.map(tile));
    if (said.browser && said.version > VERSION) {
      const next = await reader.file(said.browser);
      if (next.checked === 'all' || (await reader.proveWhole(said.browser))) fresh = next;
    }
    if (fresh && now() && !store.get('later', []).includes(fresh.id)) {
      active.note = { text: 'A newer version of this browser is on the chain. This one keeps working, and the new one stays in the menu.', more: ['Save it', () => save(fresh.bytes, 'text/html', 'doge-browser.html')], then: () => store.set('later', [...store.get('later', []), fresh.id]) };
      drawBar();
    }
    offers = said.offers.filter(lacks);
    const unseen = offers.filter((o) => !store.get('offered', []).includes(o.title));
    if (unseen.length && now() && !active.note) {
      active.note = {
        text: `New for this browser: ${unseen[0].title}. ${unseen[0].about}`,
        more: ['Look at it', () => go(active, { page: 'settings' })],
        then: () => store.set('offered', [...store.get('offered', []), ...unseen.map((o) => o.title)]),
      };
      drawBar();
    }
  } catch {
    // News can wait. Being locked in can't.
    await new Promise((done) => setTimeout(done, 60));
    if (!walled || !now()) return;
    active.note = { text: 'This viewer does not let the browser ask anybody, so names won’t open here.', more: ['What now?', () => lockedIn(active)] };
    drawBar();
  }
}

const ASK = {
  index: ['Who holds a name', 'Indexes, one per line. Two run by different people catch each other’s mistakes.'], handle: ['Who holds an @handle', 'The same for @handles.'],
  tx: ['Transactions', 'Any explorer works, because the id proves the bytes.'], next: ['What spent a transaction', 'This is how a big file is followed to its end.'],
  spent: ['Whether a name was sold since', 'Asked of somebody who is not the index, because an old answer would show who held it before.'],
  live: ['Live facts for pages', 'Some pages ask about the chain while they run, such as its height (/r/blockheight).'],
  content: ['Files too big for one transaction', 'Checked against the chain after they arrive.'],
};
const apply = (next) => {
  store.set('sources', next);
  // The rule about frames is fixed once a page is open.
  location.reload();
};
const keepAddons = () => store.set('addons', addons);
/** Takes a suggestion. An add-on or a search works at once. Another index needs a fresh start. */
function take(offer, tab) {
  if (offer.addon) {
    addons = [...addons.filter((a) => a.id !== offer.addon.id), offer.addon];
    keepAddons();
  }
  if (offer.search) {
    settings.search = offer.search;
    keepSettings();
  }
  const next = withIndex(sources, offer);
  if (JSON.stringify(next) !== JSON.stringify(sources)) apply(next);
  else void load(tab);
}
function settingsPage(tab) {
  const check = (key, text) => {
    const box = Object.assign(el('input'), { type: 'checkbox', checked: settings[key], onchange: () => ((settings[key] = box.checked), keepSettings()) });
    return el('label.check', box, text);
  };
  const theme = el('select', ...[['', 'Same as this device'], ['light', 'Light'], ['dark', 'Dark']].map(([value, text]) => Object.assign(el('option', text), { value })));
  theme.value = settings.theme;
  theme.onchange = () => ((settings.theme = theme.value), keepSettings());
  const start = Object.assign(el('input.text'), { value: settings.start, placeholder: 'Leave empty for the start page' });
  start.onchange = () => {
    const at = parseAddress(start.value);
    settings.start = at ? addressText(at) : '';
    start.value = settings.start;
    keepSettings();
  };
  const search = Object.assign(el('input.text'), { value: settings.search, placeholder: 'find.doge/?q={words}' });
  search.onchange = () => {
    settings.search = goodSearch(search.value.trim()) ? search.value.trim() : '';
    if (search.value.trim() && !settings.search) toast('That needs a Doge name with {words} in it.');
    search.value = settings.search;
    keepSettings();
  };
  const [adding, kinds] = [['Inscription id', 'Which page'], ['model/*, audio/midi', 'What it opens']].map(([placeholder, name]) => {
    const box = Object.assign(el('input.text'), { placeholder });
    box.setAttribute('aria-label', name);
    return box;
  });
  const areas = Object.fromEntries(Object.keys(ASK).map((k) => [k, Object.assign(el('textarea'), { value: sources[k].join('\n'), rows: Math.min(4, sources[k].length + 1), spellcheck: false })]));
  const said = el('span');
  said.setAttribute('role', 'status');
  return el('div.page', el('h1', 'Settings'), !disk && el('p.soft', 'This copy forgets everything when you close it. Keep a copy on your own disk to change that.'),
    el('h2', 'Looks'), theme,
    el('h2', 'New tabs open'), start,
    el('h2', 'Search'), search, el('p.soft', 'A site that searches. What you type goes there when it is not a name.'),
    el('h2', 'Memory'), check('history', 'Remember the sites I open'), check('tabs', 'Open my tabs again next time'),
    el('p'), el('div.row',
      button('.btn', () => (store.keys().filter((k) => k.startsWith('site ')).forEach(store.drop), toast('Gone. Sites start fresh.')), 'Forget what sites saved'),
      button('.btn', () => (void shelf?.clear(), toast('Gone. Files are read from the chain again.')), 'Forget saved files'),
      button('.btn', () => save(JSON.stringify({ favorites, settings, sources, addons }, null, 2), 'application/json', 'doge-browser-backup.json'), 'Save a backup'),
      button('.btn', async () => {
        const [file] = await choose({ accept: '.json' });
        try {
          const b = JSON.parse(await file.text());
          if (!b || typeof b !== 'object' || !(b.favorites || b.settings || b.sources)) throw new Error('not ours');
          favorites = [...favorites, ...placesIn(b.favorites).filter((f) => !favorites.some((o) => o.to === f.to))];
          addons = [...addons, ...listOf(b.addons).map(goodAddon).filter((a) => a && !addons.some((o) => o.id === a.id))];
          if (b.settings) settings = settingsIn(b.settings);
          store.set('favorites', favorites);
          keepAddons();
          keepSettings();
          if (b.sources) apply(sourcesIn(b.sources));
          else void load(tab);
        } catch {
          toast('That is not a backup of this browser.');
        }
      }, 'Read a backup')),
    offers.some(lacks) && el('h2', 'Suggested'),
    ...offers.filter(lacks).map((o) => el('div.drop', el('b', o.title), o.about && el('p', o.about),
      ...Object.keys(HOLES).filter((k) => o[k]).map((k) => el('div.fact', el('span', ASK[k][0]), el('code', o[k]))),
      o.addon && el('div.fact', el('span', 'Opens'), el('code', o.addon.opens.join(', '))), o.search && el('div.fact', el('span', 'Search'), el('code', o.search)),
      el('p.soft', 'Suggested by the holder of the name this browser gets its news from. You decide.'), button('.btn', () => take(o, tab), 'Add it'))),
    el('h2', 'Add-ons'), el('p.soft', 'An add-on is a page on the chain that opens other files: 3D models, music, or web pages in a new way. It runs in the same closed box as a site.'),
    addons.length > 0 && el('ul.list', ...addons.map((a) => el('li', button('', () => go(tab, { to: a.id }), el('span', a.title), el('span.soft', a.opens.join(', '))), button('.btn', () => {
      addons = addons.filter((b) => b !== a);
      keepAddons();
      void load(tab);
    }, 'Remove')))),
    el('p'), adding, el('p'), kinds, el('p'), button('.btn', async () => {
      const id = parseAddress(adding.value)?.id;
      const addon = goodAddon({ id, opens: kinds.value.toLowerCase().split(/[\s,]+/).filter(Boolean), title: 'Add-on' });
      if (!addon) return toast('That needs an inscription id, and kinds like model/* or audio/midi.');
      const page = await reader.file(id).catch(() => null);
      addon.title = (page && new DOMParser().parseFromString(new TextDecoder().decode(page.bytes), 'text/html').title.trim().slice(0, 60)) || `Add-on ${id.slice(0, 8)}`;
      take({ addon }, tab);
    }, 'Add an add-on'),
    el('h2', 'Where to ask'), el('p.soft', 'This browser takes nobody’s word for it, but it has to ask somebody. Add your own node, or an index run by somebody else.'),
    ...Object.entries(ASK).flatMap(([k, [title, why]]) => {
      const l = el('label', el('b', title), el('div.soft', why));
      areas[k].setAttribute('aria-label', title);
      return [l, areas[k]];
    }),
    el('p'), el('div.row', button('.btn.main', () => {
      const next = {};
      for (const [k, [title]] of Object.entries(ASK)) {
        next[k] = areas[k].value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!next[k].length || next[k].some((l) => !goodSource(k, l))) {
          said.textContent = `${title}: each line needs to be a web address with ${HOLES[k]} in it.`;
          return;
        }
      }
      apply(next);
    }, 'Save'), button('.btn', () => apply(DEFAULTS), 'Put back the defaults'), said),
    el('h2', 'About'), el('p.soft', `Doge browser, version ${VERSION}. One file, public domain. How it checks things: github.com/jonheaven/dns`));
}

function choose({ accept = '', folder = false } = {}) {
  return new Promise((done) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: folder, accept, webkitdirectory: folder, onchange: () => done([...input.files]) });
    input.click();
  });
}
async function openFiles(list) {
  const files = await Promise.all(list.filter((f) => !/(^|\/)(\.|node_modules\/)/.test(f.path)).slice(0, 2000).map(async ({ path, file }) => ({ path, bytes: new Uint8Array(await file.arrayBuffer()) })));
  if (!files.length) return;
  go(active, { page: 'disk', path: '/', site: localSite(files, reader), key: Date.now() });
}
const pickFiles = async (folder) => openFiles((await choose({ folder })).map((file) => ({ path: file.webkitRelativePath || file.name, file })));
async function walk(entry, into = []) {
  if (entry.isFile) into.push({ path: entry.fullPath.slice(1), file: await new Promise((a, b) => entry.file(a, b)) });
  else {
    const r = entry.createReader();
    for (;;) {
      const some = await new Promise((a, b) => r.readEntries(a, b));
      if (!some.length) break;
      for (const e of some) await walk(e, into);
    }
  }
  return into;
}
addEventListener('dragover', (e) => (e.preventDefault(), active.box.classList.add('over')));
addEventListener('dragleave', () => active.box.classList.remove('over'));
addEventListener('drop', async (e) => {
  e.preventDefault();
  active.box.classList.remove('over');
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const files = [];
  for (const entry of entries) await walk(entry, files);
  void openFiles(files);
});

// ---------- sheets and menus ----------

function toast(...inside) {
  $('toast').replaceChildren(...inside);
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($('toast').hidden = true), 5000);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = Object.assign(el('textarea'), { value: text });
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('Copied');
}
function qr(text) {
  const grid = qrCode(text);
  const size = grid.length + 8;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', grid.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join(''));
  svg.append(p);
  return svg;
}
const proofLine = ({ who, ok, text }) => {
  if (who) return el('li.who', who);
  const m = el('span.mark', SIGNS[ok][0]);
  m.setAttribute('aria-label', SIGNS[ok][1]);
  return el(`li.is-${ok}`, m, el('span', text));
};
const isShown = (kind) => !$('sheet').hidden && $('sheet').dataset.kind === kind;
function closeSheet() {
  $('sheet').hidden = $('back-drop').hidden = true;
  $('sheet').dataset.kind = '';
}
function openSheet(kind) {
  const sheet = $('sheet');
  sheet.className = kind === 'menu' ? 'menu' : '';
  sheet.dataset.kind = kind;
  sheet.replaceChildren(...SHEETS[kind]().filter(Boolean));
  sheet.hidden = $('back-drop').hidden = false;
  const by = (kind === 'shield' ? $('shield') : $('more')).getBoundingClientRect();
  sheet.style.top = `${by.bottom + 6}px`;
  if (kind === 'shield') Object.assign(sheet.style, { left: `${Math.max(8, by.left - 8)}px`, right: 'auto' });
  else Object.assign(sheet.style, { left: 'auto', right: '8px' });
  sheet.querySelector('button,input,a')?.focus({ preventScroll: true });
}
const item = (sign, text, run, key) => button('.item', () => {
  closeSheet();
  run();
}, icon(sign), text, key && el('kbd', key));
const shareLink = () => `${/^https?:$/.test(location.protocol) ? location.href.split('#')[0] : PUBLIC}#${hashOf(active)}`;

/** A subname without an address of its own can't be paid. */
const canPay = (r) => Boolean(r?.owner && (!r.parent || r.records.address));

const SHEETS = {
  web() {
    const { website, from, proofs } = active.result;
    const signed = proofs.some((p) => p.name === from && p.lines.some((l) => l.link && l.ok));
    return [
      el('h2', `${from} also has an ordinary website`),
      el('p', 'You are on its site from the chain. The other one is not on the chain, so nothing on it can be checked here, and it can change at any time.'),
      el('p', signed ? 'The holder of the name signed this link.' : 'This link is what the index says. It is not in the newest record, so it was not checked.'),
      el('p', outside(website, `Continue to ${website}`)),
    ];
  },
  shield() {
    const { result, here } = active;
    const r = result?.record;
    const name = here?.name ?? '';
    const list = el('ul', ...active.proof.map(proofLine));
    list.id = 'proof';
    return [
      el('h2', { good: 'Checked against the chain', part: 'Partly checked', wrong: 'Stopped: this does not add up', none: 'Nothing to check here' }[active.state]),
      active.via && el('p', `The site belongs to ${active.via}.`),
      list,
      r?.parent && el('p', `${name} is a part of ${r.parent}. Whoever holds ${r.parent} can change or remove it.`),
      r && el('div.fact', el('span', r.parent ? `Holder of ${r.parent}` : 'Holder'), el('code', r.owner ?? 'nobody')),
      r && el('div.fact', el('span', 'Claimed in'), el('code', r.claim)),
      active.used?.size > 0 && el('div.fact', el('span', 'Files'), el('span', `${active.used.size}, ${[...active.used.values()].reduce((n, f) => n + f.bytes.length, 0).toLocaleString()} bytes`)),
      active.frame && el('p.soft', 'A site runs in a box of its own. It can’t see your other tabs, your files or a wallet. What you type into it can still leave through a link you click, so never type wallet words, keys or passwords into one.'),
      canPay(r) && button('.btn', () => openSheet('pay'), `Send DOGE to ${name}`),
    ];
  },
  menu() {
    const here = step();
    const site = active.frame || active.used?.size;
    const zoom = store.get('zoom', {});
    const key = active.here?.name ?? active.here?.id;
    const out = el('output', `${Math.round(zoomOf(key) * 100)}%`);
    const scale = (by) => () => {
      const next = by ? Math.min(3, Math.max(0.3, Math.round((zoomOf(key) + by) * 10) / 10)) : 1;
      zoom[key] = next;
      if (!active.quiet) store.set('zoom', zoom);
      out.textContent = `${Math.round(next * 100)}%`;
      if (active.frame) active.frame.style.zoom = next === 1 ? '' : next;
    };
    const minus = button('.tool', scale(-0.1), '−');
    const plus = button('.tool', scale(0.1), '+');
    minus.setAttribute('aria-label', 'Smaller');
    plus.setAttribute('aria-label', 'Bigger');
    return [
      item('plus', 'New tab', () => newTab(), 'Alt T'),
      item('quiet', 'New private tab', () => newTab('', { quiet: true })),
      closed.length > 0 && item('undo', 'Reopen closed tab', reopen),
      matchMedia('(max-width:640px)').matches && item('forward', 'Forward', () => move(active, 1)),
      matchMedia('(max-width:640px)').matches && item('reload', 'Reload', () => load(active)),
      here.to && item('star', favorites.some((f) => f.to === here.to) ? 'Remove from favorites' : 'Add to favorites', toggleStar),
      item('clock', 'History', () => go(active, { page: 'history' })),
      el('hr'),
      active.frame && el('div.zoom', el('span', 'Zoom'), minus, out, plus),
      item('full', 'Full screen', fullScreen),
      active.pages?.length > 1 && item('pages', `Pages of this site (${active.pages.length})`, () => openSheet('pages')),
      active.result?.website && item('out', 'Its ordinary website', () => openSheet('web')),
      active.result?.record && !active.result.record.parent && item('clock', 'Earlier versions', () => openSheet('past')),
      ...(kindNow() ? addons.filter((a) => fits(a, kindNow().type)).map((a) => item('box', `Open with ${a.title}`, () => go(active, { to: openWith(a, kindNow().id) }))) : []),
      here.to && item('share', 'Share', () => openSheet('share')),
      canPay(active.result?.record) && item('coin', `Send DOGE to ${active.here.name}`, () => openSheet('pay')),
      globalThis.speechSynthesis && (active.frame && active.page || active.box.querySelector('pre')) && (speechSynthesis.speaking ? item('voice', 'Stop reading', () => speechSynthesis.cancel()) : item('voice', 'Read it to me', readAloud)),
      active.log?.length > 0 && item('warn', `Problems on this page (${active.log.length})`, () => openSheet('log')),
      site && el('hr'),
      site && item('save', isPage(mainFile()?.type ?? '') ? 'Save this page' : 'Save this file', () => {
        const file = mainFile();
        const type = file.type.split(';')[0];
        const name = (active.here.name ?? 'inscription').replace(/[^\p{L}\p{N}.-]/gu, '_');
        if (isPage(type)) save(active.page.save, 'text/html', `${name}.html`);
        else save(file.bytes, type, `${name}.${endingOf(type)}`);
      }),
      active.frame && active.page && item('print', 'Print', () => active.frame.contentWindow.postMessage({ dogePrint: true }, '*')),
      active.source && active.page && item('code', 'See the source', () => {
        const text = active.source;
        go(newTab('', { show: true }), { page: 'source', text });
      }),
      el('hr'),
      item('folder', 'Try a site from this device', () => pickFiles(true)),
      item('gear', 'Settings', () => go(active, { page: 'settings' })),
      fresh && item('up', 'Save the newer version', () => save(fresh.bytes, 'text/html', 'doge-browser.html')),
      item('copy', 'Keep a copy of this browser', () => save(SELF, 'text/html', 'doge-browser.html')),
    ];
  },
  pages: () => [el('h2', 'Pages of this site'), el('ul.list', ...active.pages.map((p) => el('li', button('', () => {
    closeSheet();
    follow(active, encodeURI(p).replaceAll('?', '%3F').replaceAll('#', '%23'), false);
  }, el('span', p)))))],
  log: () => [el('h2', 'Problems on this page'), el('p.soft', 'For whoever makes this site.'), el('ul.list', ...active.log.map((l) => el('li', el('code.addr', l))))],
  past() {
    const { name } = active.here;
    const tab = active;
    const box = el('div', el('p.soft', 'Reading the chain…'));
    olderSites(name, readerOf(tab)).then((sites) => {
      if (!sites.length) return box.replaceChildren(el('p', 'This name never showed a site.'));
      const day = (s) => (s.at ? new Date(s.at).toLocaleDateString([], { dateStyle: 'long' }) : `Block ${s.height.toLocaleString()}`);
      box.replaceChildren(el('ul.list', ...sites.map((s) => el('li', button('', () => {
        closeSheet();
        go(tab, { to: s.site });
      }, el('span', day(s)), s.site === tab.result?.record?.records.site && el('span.soft', 'now'))))), el('p'),
      el('p.soft', 'Nothing on the chain is ever lost, so an old version opens the way it was. An earlier holder may have made it.'));
    }).catch((e) => box.replaceChildren(el('p', e.message)));
    return [el('h2', `Earlier versions of ${name}`), box];
  },
  tabs: () => [el('h2', 'Tabs'), el('ul.list', ...tabs.map((t) => {
    const x = button('.tool', () => (closeTab(t), openSheet('tabs')), icon('stop'));
    x.setAttribute('aria-label', `Close ${nameOf(t)}`);
    return el('li', button('', () => (closeSheet(), select(t)), mark(t), el('span', t.quiet ? `${nameOf(t)} (private)` : nameOf(t))), x);
  })), el('p'), button('.btn.main', () => (closeSheet(), newTab()), 'New tab')],
  share() {
    const link = shareLink();
    const site = active.result?.site ?? active.result?.id;
    const fixed = active.here?.name && site ? addressText({ id: site, path: active.result.site ? active.here.path : '/' }) : null;
    let code = null;
    try {
      code = qr(link);
    } catch {
      // Too long for a code.
    }
    return [el('h2', step().to), code, el('p.soft', 'The link opens this page in the Doge browser, in any web browser.'), el('div.row',
      button('.btn.main', () => copy(link), 'Copy the link'), button('.btn', () => copy(step().to), 'Copy the name'),
      fixed && fixed !== step().to && button('.btn', () => copy(`${link.split('#')[0]}#${encodeURI(fixed)}`), 'Copy a link to this version, forever'),
      navigator.share && button('.btn', () => navigator.share({ title: active.title || step().to, url: link }).catch(() => undefined), 'Share…'))];
  },
  pay() {
    const { record } = active.result;
    const { name } = active.here;
    const box = el('div', el('p.soft', 'Checking the address…'));
    // Asked again now, not taken from when the page was opened: a name can be sold while a tab stays open.
    const again = newReader(null);
    again.answers(name).then((said) => {
      if (disagreement(said) || said[0].record?.owner !== record.owner) return { ok: false, text: 'The holder of this name changed, or the indexes disagree about it. Reload the page first.' };
      return provePayTo(name, said[0].record, again);
    }).catch(() => ({ ok: false, text: 'Nobody could say right now who holds this name, so no address is shown. Try again when you are connected.' })).then(({ address, ok, text }) => {
      if (!address || ok === false) return box.replaceChildren(el('p', text));
      const amount = Object.assign(el('input.text'), { type: 'text', inputMode: 'decimal', placeholder: 'Any amount' });
      amount.setAttribute('aria-label', 'Amount in DOGE');
      const picture = el('div');
      const open = outside('', 'Open in a wallet');
      open.className = 'btn main';
      open.style.textDecoration = 'none';
      const line = el('ul', proofLine({ ok, text }), record.pending && proofLine({ ok: null, text: 'Better wait: for about half an hour somebody who paid earlier can still win this name.' }));
      line.id = 'proof';
      const update = () => {
        const n = /^\d{1,11}(\.\d{1,8})?$/.test(amount.value.trim()) && Number(amount.value) > 0 ? `?amount=${amount.value.trim()}` : '';
        open.href = `dogecoin:${address}${n}`;
        picture.replaceChildren(qr(open.href));
      };
      amount.oninput = update;
      update();
      box.replaceChildren(line, picture, el('code.addr', address), amount, el('p'), el('div.row', button('.btn', () => copy(address), 'Copy the address'), open), el('p'), el('p.soft', 'This browser has no wallet, on purpose. You pay from your own.'));
    });
    return [el('h2', `Send DOGE to ${name}`), box];
  },
};

const mainFile = () => [...(active.used?.values() ?? [])][0];
/** The file on screen, for add-ons: { id, type }. */
const kindNow = () => {
  const { id } = active.result ?? {};
  return id && !id.startsWith('disk:') && active.used.has(id) ? { id, type: active.used.get(id).type } : null;
};
function readAloud() {
  const text = active.box.querySelector('pre')?.textContent;
  if (text) return say(text);
  active.reading = true;
  active.frame.contentWindow.postMessage({ dogeRead: true }, '*');
}
function say(text) {
  speechSynthesis.cancel();
  // Many voices stop in the middle of a long text, so it goes one sentence at a time.
  const parts = text.slice(0, 100_000).match(/[^.!?\n]{1,240}[.!?]*/g)?.filter((s) => s.trim()) ?? [];
  if (!parts.length) return toast('There is nothing to read here.');
  for (const s of parts) speechSynthesis.speak(new SpeechSynthesisUtterance(s));
}
function toggleStar() {
  const { to } = step();
  favorites = favorites.some((f) => f.to === to) ? favorites.filter((f) => f.to !== to) : [...favorites, { to, title: active.title, icon: active.icon.length < 8_000 ? active.icon : '' }];
  store.set('favorites', favorites);
  drawBar();
}
function fullScreen() {
  document.body.classList.add('wide');
  $('show').hidden = false;
  document.documentElement.requestFullscreen?.().catch(() => undefined);
}
function smallScreen() {
  document.body.classList.remove('wide');
  $('show').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
}
document.addEventListener('fullscreenchange', () => !document.fullscreenElement && smallScreen());

// ---------- what a site asks for ----------

function follow(tab, ref, asTab) {
  const where = followLink(ref, tab.here ?? { name: 'x', path: '/' });
  if (!where) return;
  const touched = navigator.userActivation?.isActive !== false;
  if (where.out) {
    if (!touched) return;
    const a = outside(where.out, 'Open it');
    a.click();
    return toast('That link leaves the chain. Nothing opened? ', a);
  }
  if (step(tab).page === 'disk' && where.to.startsWith(tab.here.name)) return go(tab, { ...step(tab), path: parseAddress(where.to.replace(tab.here.name, 'a.b')).path });
  if (asTab && touched) newTab(where.to, { quiet: tab.quiet });
  else go(tab, { to: where.to });
}
const HANDLERS = {
  async dogeGet(tab, { dogeGet: ref, n, as }, source) {
    let got = { status: 0 };
    try {
      if (/^\/r\//.test(ref)) {
        got = await readerOf(tab).more(ref);
        tab.usesHost = true;
      } else {
        const f = await tab.page.load(String(ref), as);
        got = f ? { status: 200, type: f.type, bytes: f.bytes } : { status: 404, type: 'text/plain', bytes: new Uint8Array() };
      }
      if (tab.page) report(tab);
      if (!tab.busy) void proveRest(tab, tab.now);
    } catch {
      // The page is told that it failed.
    }
    source.postMessage({ n, ...got }, '*');
  },
  dogeHost(tab) {
    tab.usesHost = true;
    report(tab);
  },
  dogeSave(tab, { dogeSave: data }) {
    if (tab.quiet || !data || typeof data !== 'object' || JSON.stringify(data).length > 500_000) return;
    if (step(tab).site) step(tab).site.saved = data;
    if (step(tab).to) store.set(savedKey(tab), Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])));
  },
  dogeLog(tab, { dogeLog: text }) {
    if (tab.log.length < 50 && !tab.log.includes(String(text))) tab.log.push(String(text).slice(0, 300));
  },
  dogeTitle(tab, { dogeTitle: text }) {
    tab.title = String(text).trim().replace(/\s+/g, ' ').slice(0, 80) || tab.title;
    if (tab === active) drawBar();
    else drawTabs();
  },
  dogeText(tab, { dogeText: text }) {
    // Only what was asked for: a page can't make this browser talk.
    if (!tab.reading) return;
    tab.reading = false;
    say(String(text));
  },
  dogeOpen: (tab, m) => follow(tab, String(m.dogeOpen), m.tab === true),
  dogePath(tab, m) {
    const to = followLink(String(m.dogePath), tab.here)?.to;
    if (!to || !step(tab).to || parseAddress(to)?.name !== tab.here.name) return;
    step(tab).to = to;
    if (tab === active) (putHash(false), drawBar());
  },
  dogeKey: (tab, m) => tab === active && KEYS[m.dogeKey]?.(),
};
addEventListener('message', (e) => {
  // Only from the frame of an open tab, and only what a link or a file request could do anyway.
  const tab = tabs.find((t) => t.frame?.contentWindow === e.source);
  if (!tab || !e.data || typeof e.data !== 'object') return;
  for (const [kind, run] of Object.entries(HANDLERS)) if (Object.hasOwn(e.data, kind)) return void run(tab, e.data, e.source);
});

// ---------- the bar ----------

/** What somebody means: an address, or one word, which is most likely a .doge name. */
const intend = (typed) => {
  const at = parseAddress(typed);
  if (at) return addressText(at);
  if (/^[^\s./?#@]+$/u.test(typed)) return `${typed.toLowerCase()}.doge`;
  return typed && settings.search ? settings.search.replace('{words}', encodeURIComponent(typed)) : typed;
};
let hints = [];
let picked = -1;
function drawHints() {
  const typed = $('address').value.trim();
  const low = typed.toLowerCase();
  const seen = new Set();
  hints = !typed || typed === step().to ? [] : [
    { to: intend(typed), about: 'Open' },
    ...[...favorites.map((f) => ({ ...f, about: '★' })), ...visited].filter((h) => h.to.toLowerCase().includes(low) || (h.title ?? '').toLowerCase().includes(low)),
  ].filter((h) => !seen.has(h.to) && seen.add(h.to)).slice(0, 7);
  $('hints').hidden = !hints.length;
  $('address').setAttribute('aria-expanded', String(Boolean(hints.length)));
  $('hints').replaceChildren(...hints.map((h, i) => {
    const li = el('li', el('b', h.to), h.title && el('span.soft', h.title), h.about && el('small', h.about));
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === picked));
    li.onpointerdown = (e) => (e.preventDefault(), openTyped(h.to));
    return li;
  }));
}
function openTyped(to) {
  hints = [];
  $('hints').hidden = true;
  $('address').blur();
  if (step().to === to) void load(active);
  else go(active, to ? { to } : { page: 'home' });
}
$('address').oninput = () => ((picked = -1), drawHints());
$('address').onfocus = () => setTimeout(() => $('address').select());
$('address').onblur = () => (($('hints').hidden = true), step() && drawBar());
$('address').onkeydown = (e) => {
  if (e.key === 'Escape') ($('address').value = step().to ?? ''), drawHints();
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!by || !hints.length) return;
  e.preventDefault();
  picked = (picked + by + hints.length) % hints.length;
  drawHints();
};
$('bar').onsubmit = (e) => {
  e.preventDefault();
  openTyped(hints[picked]?.to ?? intend($('address').value.trim()));
};
$('back').onclick = () => move(active, -1);
$('forward').onclick = () => move(active, 1);
$('reload').onclick = () => {
  if (active.busy) return stop(active);
  // Ask again who holds the name. Files never change, so they stay.
  reader = newReader();
  hushed = newReader(null);
  void load(active);
};
$('new').onclick = () => newTab();
$('star').onclick = toggleStar;
$('web').onclick = () => openSheet('web');
$('show').onclick = smallScreen;
for (const [id, kind] of [['shield', 'shield'], ['more', 'menu'], ['count', 'tabs']]) $(id).onclick = () => (isShown(kind) ? closeSheet() : openSheet(kind));
$('back-drop').onclick = closeSheet;
const KEYS = { KeyT: () => newTab(), KeyW: () => closeTab(active), KeyL: () => $('address').focus(), KeyR: () => $('reload').click() };
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sheet').hidden) return closeSheet();
  if (!e.altKey || e.ctrlKey || e.metaKey) return;
  const run = KEYS[e.code] ?? (/^Digit[1-9]$/.test(e.code) && tabs[e.code.slice(5) - 1] ? () => select(tabs[e.code.slice(5) - 1]) : null);
  if (run) (e.preventDefault(), run());
});

// ---------- start ----------

// A page that never lets go would stop this browser again at every start. So the open page is noted while it runs, and
// a note that nobody took away means that the browser stopped with it. Another window keeps its note fresh.
const BEAT = 2_000;
const noted = store.get('running');
let noting = false;
const stuck = noted && Date.now() - Number(noted.at) > 2 * BEAT ? noted.to : null;
function beat(leaving = false) {
  const runs = !leaving && !document.hidden && active?.frame && step().to && !active.quiet;
  if (runs) store.set('running', { to: step().to, at: Date.now() });
  else if (noting) store.drop('running');
  noting = Boolean(runs);
}
setInterval(beat, BEAT, false);
addEventListener('pagehide', () => beat(true));
document.addEventListener('visibilitychange', () => beat());

const last = settings.tabs ? store.get('tabs', null) : null;
const first = readHash();
for (const to of listOf(last?.open).filter((t) => typeof t === 'string').slice(0, 40)) if (to || !first) newTab(to, { show: false });
if (first && !tabs.some((t) => step(t).to === first)) newTab(first, { show: false });
for (const t of tabs) t.held = Boolean(stuck) && step(t).to === stuck;
const mine = first ? tabs.find((t) => step(t).to === first) : tabs[last?.at] ?? tabs[0];
if (mine) select(mine);
else newTab(settings.start);
