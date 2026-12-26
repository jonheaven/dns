import { DEFAULTS, HOLES, addressText, endingOf, followLink, goodSource, isHandle, localSite, makeReader, openAddress, packPage, parseAddress, provePayTo, readNews, siteFiles, withIndex } from './app.mjs';
import { qrCode } from './qr.mjs';

/** A viewer that shows inscriptions may forbid them to ask anybody anything. Then no name can open, and that is worth saying. */
let walled = false;
document.addEventListener('securitypolicyviolation', (e) => (walled ||= e.effectiveDirective === 'connect-src'));

const $ = (id) => document.getElementById(id);
/** This page exactly as it was inscribed, so anyone can keep a copy that works from a disk. */
const SELF = `<!doctype html>\n${document.documentElement.outerHTML}`;
const PUBLIC = 'https://doginals.lol/browser';

const ICONS = {
  back: 'M15 5l-7 7 7 7', forward: 'M9 5l7 7-7 7', reload: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6', stop: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14',
  star: 'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 8h2.7a4 4 0 0 1 0 8H9.5zM8 12h4', save: 'M12 4v11M8 11l4 4 4-4M5 20h14',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', folder: 'M3 6h6l2 2h10v11H3z', gear: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1',
  pages: 'M7 3h8l4 4v14H7zM15 3v4h4', up: 'M12 20V8M7 12l5-5 5 5M5 4h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', undo: 'M4 9h10a6 6 0 0 1 0 12h-3M8 5L4 9l4 4',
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
let settings = { theme: '', start: '', history: true, tabs: true, ...store.get('settings', {}) };
let favorites = store.get('favorites', []);
let visited = store.get('history', []);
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

const sources = { ...structuredClone(DEFAULTS), ...store.get('sources', {}) };
let reader = makeReader(sources, (...a) => fetch(...a), shelf);

// A site must not move its frame to a server and take along what somebody typed. Frames inherit this rule.
document.head.append(Object.assign(document.createElement('meta'), {
  httpEquiv: 'Content-Security-Policy',
  content: `frame-src blob: data: ${sources.content.map((u) => u.replace(/\{id\}.*$/, '')).join(' ')}; object-src 'none'; form-action 'none'; base-uri 'none'`,
}));

// ---------- tabs ----------

/** A tab: { stack, at, box, ... }. A step in its stack is { to } for an address, or { page } for one of our own. */
const tabs = [];
const closed = [];
let active = null;
const step = (tab = active) => tab.stack[tab.at];
const PAGE_NAMES = { home: 'New tab', history: 'History', settings: 'Settings', source: 'Page source', disk: 'Your files' };
const nameOf = (tab) => tab.title || step(tab).to || PAGE_NAMES[step(tab).page];

function newTab(to = settings.start, { show = true } = {}) {
  const tab = { stack: [to ? { to } : { page: 'home' }], at: 0, box: el('div.view'), turn: 0, proof: [], state: 'none', title: '', icon: '' };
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
  if (step(tab).to) closed.push(step(tab).to);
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
const hashOf = (tab) => (step(tab).to ? encodeURI(step(tab).to).replaceAll('#', '%23').replaceAll('?', '%3F') : '');
const readHash = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return location.hash.slice(1);
  }
};
function putHash(push) {
  if (readHash() === (step().to ?? '')) return;
  if (push) location.hash = hashOf(active);
  else {
    try {
      history.replaceState(null, '', `#${hashOf(active)}`);
    } catch {
      location.hash = hashOf(active);
    }
  }
}
addEventListener('hashchange', () => {
  const to = readHash();
  if (to === (step().to ?? '')) return;
  for (const by of [-1, 1]) if ((active.stack[active.at + by]?.to ?? '') === to && active.stack[active.at + by]) return move(active, by);
  go(active, to ? { to } : { page: 'home' }, { push: false });
});

function mark(tab, size = '') {
  if (tab.icon) return Object.assign(el('img.fav'), { src: tab.icon, alt: '' });
  if (size) return el('span.letter', [...String(nameOf(tab)).replace(/^@/, '')][0]?.toUpperCase() ?? 'Ð');
  const i = icon(step(tab).to ? 'globe' : 'star');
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
  if (settings.tabs) store.set('tabs', { open: tabs.map((t) => step(t).to ?? ''), at: tabs.indexOf(active) });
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
  document.title = to ? (active.title ? `${active.title} · ${to}` : to) : active.title || 'Doge browser';
  drawTabs();
}

// ---------- showing things ----------

function show(tab, node) {
  tab.frame = node.tagName === 'IFRAME' ? node : null;
  tab.waiting = false;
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
function plain(file) {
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
  return el('div.page.message', el('h1', 'This is a file, not a page'), el('p', `${type || 'Unknown kind'}, ${file.bytes.length.toLocaleString()} bytes.`), button('.btn.main', () => save(file.bytes, type, file.id), 'Save the file'));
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
  const files = [...used.values()];
  if (files.length) lines.push(filesLine(files));
  if (usesHost) lines.push({ ok: null, text: 'This page loads more by itself while it runs. That part comes from the content host and is not checked.' });
  const states = lines.filter((l) => !l.who).map((l) => l.ok);
  const hosts = [...new Set((result.said ?? []).map((s) => s.from))];
  const wanted = (isHandle(result.name ?? '') ? sources.handle : sources.index).length;
  if (hosts.length > 1) lines.push({ ok: true, text: `${hosts.length} indexes agree: ${hosts.join(', ')}.` });
  else if (hosts.length && wanted > 1) lines.push({ ok: null, text: `Only ${hosts[0]} answered. The other ${wanted > 2 ? 'indexes' : 'index'} did not, so nobody checked it for something it hides.` });
  else if (hosts.length) {
    lines.push({ ok: null, text: `Only one index was asked: ${hosts[0]}. It can’t forge the holder’s signature, but it could hide an earlier claim of this name or a newer record. In Settings you can add an index run by somebody else to catch that.` });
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
  Object.assign(tab, { busy: true, note: null, proof: [], state: 'none', result: null, used: new Map(), usesHost: false, pages: [], page: null, here: null, title: '', icon: '' });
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
  const address = parseAddress(to);
  if (!address) {
    return message(tab, 'That is not a Doge name', 'A name has a dot in it, like wizard.dog, or starts with @. You can also paste the id of an inscription.');
  }
  tab.here = address;
  const result = await openAddress(address, reader, choose);
  if (!now()) return;
  tab.result = result;
  if (result.kind === 'disagree') return askWhich(tab, result);
  if (result.twins.length) {
    tab.note = { bad: true, text: `Careful: ${result.twins.length === 1 ? 'another name looks' : `${result.twins.length} other names look`} exactly like ${result.name} and may belong to somebody else. Copy the name from a place you trust.` };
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
    return message(tab, `Nobody holds ${result.name}`, 'It is free to claim.', website && el('p', 'Looking for the ordinary website? ', outside(`https://${result.name}${address.path}`)));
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
    return message(tab, 'This site has no such page', address.path, button('.btn.main', () => go(tab, { to: result.name }), 'Go to its front page'));
  }
  const file = await reader.file(result.id);
  tab.used.set(result.id, file);
  const { fileAt, pages } = await siteFiles(result.site, reader);
  tab.pages = pages;
  const node = isPage(file.type) ? await framed(tab, file, address, { fileAt, reader }) : plain(file);
  if (!now()) return;
  report(tab);
  show(tab, node);
  if (tab.frame && !store.get('warned')) tab.note ??= { text: 'Sites here are made by whoever holds the name, not by this browser. Never type wallet words, keys or passwords into one.', then: () => store.set('warned', true) };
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
    saved: step(tab).to ? store.get(savedKey(tab), {}) : (step(tab).site?.saved ?? {}),
  });
  Object.assign(tab, { page, source: html, title: page.title, icon: page.icon });
  return frame(page.html, page.title || address.name || 'Inscription', store.get('zoom', {})[address.name ?? address.id] ?? 1);
}

/** The site is on screen. Now follow its big files to the end, one at a time. */
async function proveRest(tab, now) {
  for (const [id, f] of tab.used) {
    if (f.checked !== 'start') continue;
    const fine = await reader.proveWhole(id).catch(() => null);
    if (!now()) return;
    if (fine === null) continue;
    report(tab);
    if (!fine) return message(tab, 'Stopped: a file does not match the chain', 'The host sent a different file from the one inscribed, so this page was closed.');
  }
}

/** A name without a site still has a face: what its holder wrote on it. */
async function profile(tab) {
  const { result } = tab;
  const r = result.record.records;
  const box = el('div.page.message');
  if (/^[0-9a-f]{64}i\d+$/.test(r.avatar ?? '')) {
    const f = await reader.file(r.avatar).catch(() => null);
    if (f && /^image\//.test(f.type)) {
      tab.used.set(r.avatar, f);
      const img = plain(f);
      img.style = 'width:112px;height:112px;object-fit:cover;border-radius:24px;margin:0 0 16px;display:block';
      box.append(img);
      report(tab);
    }
  }
  box.append(el('h1', result.name), el('p', r.content || 'This name has no site yet.'));
  const facts = { Holder: result.record.owner, Lightning: r.lightning, Nostr: r.nostr, ...(r.txt && typeof r.txt === 'object' ? r.txt : {}) };
  for (const [k, v] of Object.entries(facts)) if (typeof v === 'string' && v) box.append(el('div.fact', el('span', k), el('code', v)));
  box.append(el('p'), button('.btn.main', () => openSheet('pay'), `Send DOGE to ${result.name}`));
  return box;
}

function remember(tab, to) {
  const known = favorites.find((f) => f.to === to);
  const face = tab.icon.length < 8_000 ? tab.icon : '';
  if (known && tab.title && (known.title !== tab.title || known.icon !== face)) {
    Object.assign(known, { title: tab.title, icon: face });
    store.set('favorites', favorites);
  }
  if (!settings.history || !tab.result || ['unregistered', 'disagree'].includes(tab.result.kind)) return;
  visited = [{ to, title: tab.title, at: Date.now() }, ...visited.filter((v) => v.to !== to)].slice(0, 400);
  store.set('history', visited);
}

// ---------- our own pages ----------

const tile = ({ to, title, icon: face, about }) => button('.tile', (e) => (e.ctrlKey || e.metaKey ? newTab(to, { show: false }) : go(active, { to })), mark({ icon: face, title: to, stack: [{ to }], at: 0 }, 'big'), el('div', el('b', title || to), (about || title) && el('small', about || to)));
const short = (list, many) => list.slice(0, many).map(tile);
async function ownPage(tab, here, now) {
  if (here.page === 'home') {
    const places = el('div.tiles', tile({ to: 'wizard.dog', about: 'The first site on a name' }));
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
    const node = isPage(file.type) ? await framed(tab, file, tab.here, site) : plain(file);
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
const lacks = (o) => Object.keys(HOLES).some((k) => o[k] && !sources[k].includes(o[k]));
async function news(places, now) {
  try {
    const said = await readNews(reader);
    if (!said) return;
    if (said.places.length && now()) places.replaceChildren(...said.places.map(tile));
    if (said.browser && store.get('own') !== said.browser) {
      const next = await reader.file(said.browser);
      if (new TextDecoder().decode(next.bytes) === SELF) store.set('own', said.browser);
      else if (next.checked === 'all' || (await reader.proveWhole(said.browser))) fresh = next;
    }
    if (fresh && now() && !store.get('later', []).includes(fresh.id)) {
      active.note = { text: 'A newer version of this browser is on the chain. This one keeps working, and the new one stays in the menu.', more: ['Save it', () => save(fresh.bytes, 'text/html', 'doge-browser.html')], then: () => store.set('later', [...store.get('later', []), fresh.id]) };
      drawBar();
    }
    offers = said.indexes.filter(lacks);
    const unseen = offers.filter((o) => !store.get('offered', []).includes(o.title));
    if (unseen.length && now() && !active.note) {
      active.note = {
        text: `There is another index to ask: ${unseen[0].title}. With two, one can’t hide something from you.`,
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
  live: ['Live facts for pages', 'Some pages ask about the chain while they run, such as its height (/r/blockheight).'],
  content: ['Files too big for one transaction', 'Checked against the chain after they arrive.'],
};
const apply = (next) => {
  store.set('sources', next);
  // The rule about frames is fixed once a page is open.
  location.reload();
};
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
  const areas = Object.fromEntries(Object.keys(ASK).map((k) => [k, Object.assign(el('textarea'), { value: sources[k].join('\n'), rows: Math.min(4, sources[k].length + 1), spellcheck: false })]));
  const said = el('span');
  said.setAttribute('role', 'status');
  return el('div.page', el('h1', 'Settings'), !disk && el('p.soft', 'This copy forgets everything when you close it. Keep a copy on your own disk to change that.'),
    el('h2', 'Looks'), theme,
    el('h2', 'New tabs open'), start,
    el('h2', 'Memory'), check('history', 'Remember the sites I open'), check('tabs', 'Open my tabs again next time'),
    el('p'), el('div.row',
      button('.btn', () => (store.keys().filter((k) => k.startsWith('site ')).forEach(store.drop), toast('Gone. Sites start fresh.')), 'Forget what sites saved'),
      button('.btn', () => (void shelf?.clear(), toast('Gone. Files are read from the chain again.')), 'Forget saved files'),
      button('.btn', () => save(JSON.stringify({ favorites, settings, sources }, null, 2), 'application/json', 'doge-browser-backup.json'), 'Save a backup'),
      button('.btn', async () => {
        const [file] = await choose({ accept: '.json' });
        try {
          const b = JSON.parse(await file.text());
          const fine = (Array.isArray(b.favorites) ? b.favorites : []).filter((f) => typeof f?.to === 'string' && parseAddress(f.to));
          favorites = [...favorites, ...fine.filter((f) => !favorites.some((o) => o.to === f.to)).map((f) => ({ to: f.to, title: String(f.title ?? ''), icon: /^data:image\//.test(f.icon) ? f.icon : '' }))];
          store.set('favorites', favorites);
          toast(`${fine.length} favorites are back.`);
        } catch {
          toast('That is not a backup of this browser.');
        }
      }, 'Read a backup')),
    el('h2', 'Where to ask'), el('p.soft', 'This browser takes nobody’s word for it, but it has to ask somebody. Add your own node, or an index run by somebody else.'),
    ...offers.filter(lacks).map((o) => el('div.drop', el('b', o.title), o.about && el('p', o.about),
      ...Object.keys(HOLES).filter((k) => o[k]).map((k) => el('div.fact', el('span', ASK[k][0]), el('code', o[k]))),
      el('p.soft', 'Suggested by the holder of the name this browser gets its news from. You decide.'), button('.btn', () => apply(withIndex(sources, o)), 'Add it'))),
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
    }, 'Save'), button('.btn', () => apply(DEFAULTS), 'Put back the defaults'), said));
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

const SHEETS = {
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
      r && el('div.fact', el('span', 'Holder'), el('code', r.owner ?? 'nobody')),
      r && el('div.fact', el('span', 'Claimed in'), el('code', r.claim)),
      active.used?.size > 0 && el('div.fact', el('span', 'Files'), el('span', `${active.used.size}, ${[...active.used.values()].reduce((n, f) => n + f.bytes.length, 0).toLocaleString()} bytes`)),
      active.frame && el('p.soft', 'A site runs in a box of its own. It can’t see your other tabs, your files or a wallet, and it can’t send what you type to a server of its own. Still, never type wallet words, keys or passwords into one.'),
      r?.owner && button('.btn', () => openSheet('pay'), `Send DOGE to ${name}`),
    ];
  },
  menu() {
    const here = step();
    const site = active.frame || active.used?.size;
    const zoom = store.get('zoom', {});
    const key = active.here?.name ?? active.here?.id;
    const out = el('output', `${Math.round((zoom[key] ?? 1) * 100)}%`);
    const scale = (by) => () => {
      const next = by ? Math.min(3, Math.max(0.3, Math.round(((zoom[key] ?? 1) + by) * 10) / 10)) : 1;
      zoom[key] = next;
      store.set('zoom', zoom);
      out.textContent = `${Math.round(next * 100)}%`;
      if (active.frame) active.frame.style.zoom = next === 1 ? '' : next;
    };
    const minus = button('.tool', scale(-0.1), '−');
    const plus = button('.tool', scale(0.1), '+');
    minus.setAttribute('aria-label', 'Smaller');
    plus.setAttribute('aria-label', 'Bigger');
    return [
      item('plus', 'New tab', () => newTab(), 'Alt T'),
      closed.length > 0 && item('undo', 'Reopen closed tab', reopen),
      matchMedia('(max-width:640px)').matches && item('forward', 'Forward', () => move(active, 1)),
      matchMedia('(max-width:640px)').matches && item('reload', 'Reload', () => load(active)),
      here.to && item('star', favorites.some((f) => f.to === here.to) ? 'Remove from favorites' : 'Add to favorites', toggleStar),
      item('clock', 'History', () => go(active, { page: 'history' })),
      el('hr'),
      active.frame && el('div.zoom', el('span', 'Zoom'), minus, out, plus),
      item('full', 'Full screen', fullScreen),
      active.pages?.length > 1 && item('pages', `Pages of this site (${active.pages.length})`, () => openSheet('pages')),
      here.to && item('share', 'Share', () => openSheet('share')),
      active.result?.record?.owner && item('coin', `Send DOGE to ${active.here.name}`, () => openSheet('pay')),
      site && el('hr'),
      site && item('save', active.page ? 'Save this page' : 'Save this file', () => {
        const [file] = active.used.values();
        const type = file.type.split(';')[0];
        const name = (active.here.name ?? 'inscription').replace(/[^\p{L}\p{N}.-]/gu, '_');
        if (active.page) save(active.page.save, 'text/html', `${name}.html`);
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
  tabs: () => [el('h2', 'Tabs'), el('ul.list', ...tabs.map((t) => {
    const x = button('.tool', () => (closeTab(t), openSheet('tabs')), icon('stop'));
    x.setAttribute('aria-label', `Close ${nameOf(t)}`);
    return el('li', button('', () => (closeSheet(), select(t)), mark(t), el('span', nameOf(t))), x);
  })), el('p'), button('.btn.main', () => (closeSheet(), newTab()), 'New tab')],
  share() {
    const link = shareLink();
    let code = null;
    try {
      code = qr(link);
    } catch {
      // Too long for a code.
    }
    return [el('h2', step().to), code, el('p.soft', 'The link opens this page in the Doge browser, in any web browser.'), el('div.row',
      button('.btn.main', () => copy(link), 'Copy the link'), button('.btn', () => copy(step().to), 'Copy the name'),
      navigator.share && button('.btn', () => navigator.share({ title: active.title || step().to, url: link }).catch(() => undefined), 'Share…'))];
  },
  pay() {
    const { record } = active.result;
    const { name } = active.here;
    const box = el('div', el('p.soft', 'Checking the address…'));
    void provePayTo(name, record, reader).then(({ address, ok, text }) => {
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
  if (asTab && touched) newTab(where.to);
  else go(tab, { to: where.to });
}
const HANDLERS = {
  async dogeGet(tab, { dogeGet: ref, n }, source) {
    let got = { status: 0 };
    try {
      if (/^\/r\//.test(ref)) {
        got = await reader.more(ref);
        tab.usesHost = true;
      } else {
        const f = await tab.page.load(ref);
        got = f ? { status: 200, type: f.type, bytes: f.bytes } : { status: 404, type: 'text/plain', bytes: new Uint8Array() };
      }
      if (tab.page) report(tab);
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
    if (!data || typeof data !== 'object' || JSON.stringify(data).length > 500_000) return;
    if (step(tab).site) step(tab).site.saved = data;
    if (step(tab).to) store.set(savedKey(tab), Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])));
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
  return /^[^\s./?#@]+$/u.test(typed) ? `${typed.toLowerCase()}.doge` : typed;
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
  reader = makeReader(sources, (...a) => fetch(...a), shelf);
  void load(active);
};
$('new').onclick = () => newTab();
$('star').onclick = toggleStar;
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

const last = settings.tabs ? store.get('tabs', null) : null;
const first = readHash();
for (const to of last?.open ?? []) if (to || !first) newTab(to, { show: false });
const mine = first ? tabs.find((t) => step(t).to === first) : tabs[last?.at] ?? tabs[0];
if (mine) select(mine);
else newTab(first || settings.start);
