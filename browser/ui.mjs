import { DEFAULTS, makeReader, openAddress, packPage, parseAddress, siteFiles } from './app.mjs';

const $ = (id) => document.getElementById(id);
/** This page exactly as it was inscribed, so anyone can keep a copy that works from a disk. */
const SELF = `<!doctype html>\n${document.documentElement.outerHTML}`;

// ---------- where to ask ----------

const KEY = 'doge-browser-sources';
let sources = structuredClone(DEFAULTS);
try {
  sources = { ...sources, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
} catch {
  // A sandboxed page has no storage. The settings then last until it is closed.
}
let reader = makeReader(sources, (...a) => fetch(...a));

function fillSources() {
  for (const kind of ['index', 'tx', 'next', 'content']) $(`ask-${kind}`).value = sources[kind].join('\n');
}
function applySources(next) {
  sources = next;
  reader = makeReader(sources, (...a) => fetch(...a));
  try {
    localStorage.setItem(KEY, JSON.stringify(sources));
  } catch {
    // Same as above.
  }
  fillSources();
  $('ask-note').textContent = 'Saved.';
  void go();
}
$('ask-save').onclick = () => {
  const next = {};
  for (const [kind, hole] of [['index', '{name}'], ['tx', '{txid}'], ['next', '{txid}'], ['content', '{id}']]) {
    next[kind] = $(`ask-${kind}`).value.split('\n').map((l) => l.trim()).filter(Boolean);
    const bad = next[kind].find((l) => !/^https?:\/\/[^\s"'<>;]+$/.test(l) || !l.includes(hole));
    if (bad || !next[kind].length) {
      $('ask-note').textContent = `Each line needs to be a web address with ${hole} in it.`;
      return;
    }
  }
  applySources(next);
};
$('ask-reset').onclick = () => applySources(structuredClone(DEFAULTS));

// ---------- showing things ----------

const el = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text ?? '', className: className ?? '' });

function show(node) {
  $('stage').replaceChildren(node);
}
function message(title, ...rest) {
  const box = el('div', '', 'message');
  box.append(el('h1', title), ...rest.map((r) => (typeof r === 'string' ? el('p', r) : r)));
  show(box);
}
function frame(html, name) {
  const f = document.createElement('iframe');
  // An origin of its own: the site cannot reach this page, its settings, or any wallet.
  f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
  f.referrerPolicy = 'no-referrer';
  f.title = name;
  f.srcdoc = html;
  $('care').hidden = false;
  show(f);
}
function plainPage(file) {
  const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type.split(';')[0] }));
  const kind = file.type.split('/')[0];
  if (kind === 'image' || kind === 'video' || kind === 'audio') {
    const media = document.createElement(kind === 'image' ? 'img' : kind);
    media.src = url;
    media.controls = true;
    media.className = 'media';
    if (/pixel|png|gif|webp/i.test(file.type)) media.style.imageRendering = 'auto';
    return show(media);
  }
  if (kind === 'text' || /json/i.test(file.type)) return show(el('pre', new TextDecoder().decode(file.bytes)));
  const a = el('a', 'Save the file');
  a.href = url;
  a.download = 'file';
  message('This page is a file your browser can’t show', a);
}

const MARK = { true: ['✓', 'Proved'], null: ['–', 'Not checked'], false: ['✕', 'Wrong'] };
function filesLine(files) {
  const count = (state) => files.filter((f) => f.checked === state).length;
  const [all, wrong, start] = [count('all'), count('wrong'), count('start')];
  if (wrong) return [false, 'A file does not match the chain. The host sent something else.'];
  if (all === files.length) return [true, `${all === 1 ? 'The file on this page is' : `All ${all} files on this page are`} exactly what the chain holds.`];
  const rest = files.length - all;
  const why = start === rest ? 'too big for one transaction, so only the start is checked so far' : 'not checked against the chain';
  return [null, `${all ? `${all} of ${files.length} files are proved. ` : ''}${rest === 1 ? 'One file is' : `${rest} files are`} ${why}.`];
}
function report(result, used, usesHost) {
  const list = $('proof');
  list.replaceChildren();
  const states = [];
  const line = (ok, text) => {
    const li = el('li', '', `is-${ok}`);
    const mark = el('span', MARK[ok][0], 'mark');
    mark.setAttribute('aria-label', MARK[ok][1]);
    li.append(mark, el('span', text));
    list.append(li);
    states.push(ok);
  };
  for (const { name, lines } of result.proofs ?? []) {
    if (result.proofs.length > 1) list.append(el('li', name, 'who'));
    for (const l of lines) line(l.ok, l.text);
  }
  const files = [...used.values()];
  if (files.length) line(...filesLine(files));
  if (usesHost) line(null, 'This page loads more inscriptions by itself. Those come from the content host and are not checked.');
  const hosts = [...new Set((result.said ?? []).map((s) => s.from))];
  if (hosts.length > 1) line(true, `${hosts.length} indexes agree: ${hosts.join(', ')}.`);
  else if (hosts.length) {
    line(null, `Only one index was asked: ${hosts[0]}. It can’t forge the holder’s signature, but it could hide an earlier claim of this name or a newer record. Add an index run by somebody else to catch that.`);
  }
  const wrong = states.includes(false);
  const badge = $('badge');
  badge.className = wrong ? 'wrong' : states.slice(0, hosts.length === 1 ? -1 : undefined).every((s) => s === true) ? 'good' : 'part';
  badge.textContent = { wrong: 'Stopped', good: hosts.length === 1 ? 'Checked, one index asked' : 'Checked', part: 'Partly checked' }[badge.className];
  badge.hidden = !states.length;
}

// ---------- opening ----------

let turn = 0;
let chosen = 0;
async function go() {
  const mine = ++turn;
  let typed = location.hash.slice(1);
  try {
    typed = decodeURIComponent(typed);
  } catch {
    // Not encoded.
  }
  $('address').value = typed;
  $('badge').hidden = true;
  $('care').hidden = true;
  $('via').textContent = '';
  $('twin').textContent = '';
  $('proof').replaceChildren();
  $('home').hidden = Boolean(typed);
  $('stage').hidden = !typed;
  document.title = typed || 'Doge browser';
  if (!typed) return;
  const address = parseAddress(typed);
  if (!address) return message('That is not a Doge name', 'A name has a dot in it, like wizard.dog.');
  message(`Opening ${address.name}…`);
  try {
    const result = await openAddress(address, reader, chosen);
    if (mine !== turn) return;
    if (result.kind === 'disagree') return askWhich(result);
    if (result.twins.length) {
      $('twin').textContent = `Careful: ${result.twins.length === 1 ? 'another name looks' : `${result.twins.length} other names look`} exactly like ${result.name} and may belong to somebody else. Copy the name from a place you trust.`;
    }
    if (result.wrong) {
      report(result, new Map());
      $('panel').open = true;
      return message('Stopped: this does not add up', 'What the index said about this name does not match the chain, so its site is not shown. The list says what was wrong.');
    }
    await draw(address, result, mine);
  } catch (e) {
    if (mine === turn) message('That did not open', e.message);
  }
}

function askWhich({ name, said }) {
  const picks = said.map((s, i) => {
    const b = el('button', `Open what ${s.from} says`);
    b.onclick = () => {
      chosen = i + 1;
      void go().finally(() => (chosen = 0));
    };
    const box = el('div', '', 'pick');
    box.append(el('strong', s.from), el('p', s.record ? `Held by ${s.record.owner}, claimed in ${s.record.claim.slice(0, 12)}…` : 'Says nobody holds it.'), b);
    return box;
  });
  message(`The indexes disagree about ${name}`, 'One of them is behind, or is hiding something. The earliest valid claim is the real one.', ...picks);
}

async function draw(address, result, mine) {
  const used = new Map();
  if (result.from && result.from !== result.name) $('via').textContent = `The site belongs to ${result.from}`;
  if (result.kind === 'unregistered') {
    report(result, used);
    return message(`Nobody holds ${result.name}`, 'It is free to claim.');
  }
  if (result.kind === 'link') {
    report(result, used);
    const a = el('a', `Continue to ${result.url}`);
    a.href = result.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return message(`${result.name} points to an ordinary website`, 'That site is not on the chain, so nothing on it can be checked here.', a);
  }
  if (result.kind === 'profile') {
    report(result, used);
    const { records: r } = result;
    return message(result.name, r.content || 'This name has no site yet.', `Held by ${r.owner}`);
  }
  const id = result.id;
  if (!id) {
    report(result, used);
    return message('This site has no such page', address.path);
  }
  const file = await reader.file(id);
  used.set(id, file);
  let usesHost = false;
  let paint = () => plainPage(file);
  if (/html/i.test(file.type)) {
    const page = await packPage(new TextDecoder().decode(file.bytes), address.path, {
      fileAt: await siteFiles(result.site, reader),
      reader,
      contentHost: sources.content[0],
      used,
      parse: (html) => new DOMParser().parseFromString(html, 'text/html'),
    });
    usesHost = page.usesHost;
    paint = () => frame(page.html, address.name);
  }
  if (mine !== turn) return;
  report(result, used, usesHost);
  paint();
  // The site is on screen. Now follow its big files to the end, one at a time.
  for (const [big, f] of used) {
    if (f.checked !== 'start') continue;
    const fine = await reader.proveWhole(big).catch(() => null);
    if (mine !== turn) return;
    if (fine === null) continue;
    report(result, used, usesHost);
    if (!fine) {
      $('panel').open = true;
      return message('Stopped: a file does not match the chain', 'The host sent a different file from the one inscribed, so this page was closed.');
    }
  }
}

addEventListener('message', (e) => {
  const open = $('stage').querySelector('iframe');
  const at = parseAddress($('address').value);
  // Only the site on screen, and only a path on that same site.
  if (!open || e.source !== open.contentWindow || !at || typeof e.data?.dogeOpen !== 'string') return;
  location.hash = at.name + encodeURI(e.data.dogeOpen);
});
addEventListener('hashchange', () => void go());
$('bar').onsubmit = (e) => {
  e.preventDefault();
  const typed = $('address').value.trim();
  if (decodeURIComponent(location.hash.slice(1)) === typed) void go();
  else location.hash = typed;
};
$('back').onclick = () => history.back();
$('forward').onclick = () => history.forward();
for (const b of document.querySelectorAll('[data-try]')) b.onclick = () => (location.hash = b.dataset.try);
$('save').onclick = () => {
  const url = URL.createObjectURL(new Blob([SELF], { type: 'text/html' }));
  Object.assign(document.createElement('a'), { href: url, download: 'doge-browser.html' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
fillSources();
void go();
