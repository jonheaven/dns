// The Doge browser: one page that opens Dogecoin names and checks what it shows. `build.mjs` packs it into one file.
import { openName, parseSiteMap, findFile } from '../reference/resolve.mjs';
import { checkRecordWriter, claimsName, dnsBody, lookKey, looseCommas, lowerName, paysAddress, readInscription, readTx, recordText } from '../reference/verify.mjs';

/** Where to ask. Anyone can change these in the page, and add more. Nothing they answer is taken on trust. */
export const DEFAULTS = {
  // Who holds a name and which records it has. Indexes run by different people are what make a lie easy to spot.
  index: ['https://doginals.lol/api/indexer/api/dns/name/{name}'],
  // The same for @ handles.
  handle: ['https://doginals.lol/api/indexer/api/at/name/{name}'],
  // Raw transactions. Any explorer will do, because the id proves the bytes.
  tx: ['https://doginals.lol/api/indexer/api/tx/{txid}/raw', 'https://api.blockcypher.com/v1/doge/main/txs/{txid}?includeHex=true&limit=1'],
  // Which transactions a big file runs over: the whole list, or which one spent another one's first output.
  next: ['https://doginals.lol/api/indexer/api/tx/{txid}/parts', 'https://api.blockcypher.com/v1/doge/main/txs/{txid}?limit=1'],
  // Files too big for one transaction.
  // Facts about the chain that a running page asks for, such as /r/blockheight.
  live: ['https://doginals.lol/api/indexer{path}'],
  content: ['https://doginals.lol/content/{id}'],
};
/**
 * Where news about this browser comes from: a page on a name, and the address that has to hold the name and sign it.
 * If the name is ever sold, the buyer can't use it. News never changes a copy by itself. It is a JSON file:
 * { "browser": "<inscription id of the newest version>", "places": [{ "open": "wizard.dog", "title": "…", "about": "…" }],
 *   "indexes": [{ "title": "…", "about": "…", "index": "https://…/{name}", "handle": "https://…/{name}" }] }
 * An index is a suggestion. It is asked only after the visitor adds it.
 */
export const NEWS = { page: 'wizard.dog/browser.json', from: 'DDMg44HLnLCHsjdviuxfLsqvUJUG7Rmrat' };
const INSCRIPTION_ID = /^[0-9a-f]{64}i\d+$/;
const WAIT = 20_000;
/** Explorers that are free to use allow about a hundred questions an hour, so the longest files are not followed. */
const MOST_PARTS = 60;
const words = (bytes) => new TextDecoder().decode(bytes);
const hostOf = (url) => url.split('/')[2] ?? url;

/**
 * Everything that talks to the outside. `get` is `fetch`, passed in so tests can answer for it. `shelf` keeps
 * transactions between visits ({ get(txid), put(txid, hex) }); it is not trusted either, the id proves what it gives.
 */
export function makeReader(sources, get, shelf = null) {
  const kept = new Map();
  const once = (key, make) => {
    if (!kept.has(key)) {
      const p = make();
      kept.set(key, p);
      p.catch(() => kept.delete(key));
    }
    return kept.get(key);
  };
  const ask = async (url) => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), WAIT);
    try {
      return await get(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } finally {
      clearTimeout(timer);
    }
  };

  /** A transaction whose bytes hash to the id, from whoever has it. */
  const tx = (txid) => once(`tx ${txid}`, async () => {
    try {
      // A device's storage may stall. Then the network is asked.
      const found = readTx(await Promise.race([shelf.get(txid), new Promise((_, no) => setTimeout(no, 1_000))]));
      if (found.id === txid) return found;
    } catch {
      // Not kept here yet.
    }
    for (const url of sources.tx) {
      try {
        const res = await ask(url.replace('{txid}', txid));
        if (!res.ok) continue;
        const body = await res.text();
        const hex = body.trim().startsWith('{') ? JSON.parse(body).hex : body.trim();
        const found = readTx(hex);
        if (found.id !== txid) continue;
        shelf?.put(txid, hex);
        return found;
      } catch {
        // The next one may have it.
      }
    }
    throw new Error(`Nobody asked has transaction ${txid.slice(0, 8)}…`);
  });

  /** An inscription: { id, type, bytes, checked }. checked: 'all', 'start' (the first transaction of a big file), 'no'. */
  const file = (id) => once(`file ${id}`, async () => {
    let first = null;
    if (id.endsWith('i0')) first = await tx(id.slice(0, 64)).then(readInscription, () => null);
    if (first && !first.left) return { id, type: first.type, bytes: first.body, checked: 'all' };
    for (const url of sources.content) {
      try {
        const res = await ask(url.replace('{id}', id));
        if (!res.ok) continue;
        const bytes = new Uint8Array(await res.arrayBuffer());
        // The start of a big file is known from the chain. A host that sends another one is wrong about this file.
        if (first && !first.body.every((b, i) => b === bytes[i])) continue;
        return { id, type: first?.type || res.headers.get('content-type') || '', bytes, checked: first ? 'start' : 'no' };
      } catch {
        // The next one may have it.
      }
    }
    // No host has it. The chain does: put it together from its transactions.
    const whole = first && (await gather(id).catch(() => null));
    if (whole) return { id, type: whole.type, bytes: whole.body, checked: 'all' };
    throw new Error(`Nobody asked has the file ${id.slice(0, 8)}…`);
  });

  /** The transaction a big file goes on in. A wrong answer is no use to anyone: the next piece has to spend this one. */
  const after = async (txid, first) => {
    for (const url of sources.next) {
      // An index can list every part at once. An explorer knows one step at a time.
      for (const about of new Set([first, txid])) {
        try {
          const said = await once(`next ${url} ${about}`, async () => {
            const res = await ask(url.replace('{txid}', about));
            if (!res.ok) throw new Error('no answer');
            return res.json();
          });
          const next = said.txids ? said.txids[said.txids.indexOf(txid) + 1]
            : about !== txid ? null
            : said.outputs ? said.outputs[0]?.spent_by : said.txid;
          if (/^[0-9a-f]{64}$/.test(next ?? '') && next !== txid) return next;
          if (said.txids) break;
        } catch {
          // The next one may know.
        }
      }
    }
    return null;
  };
  /** A big file, followed through all its transactions. */
  const gather = (id) => once(`whole ${id}`, async () => {
    const parts = [await tx(id.slice(0, 64))];
    for (;;) {
      const read = readInscription(parts);
      if (!read.left) return read;
      const next = parts.length < MOST_PARTS && (await after(parts.at(-1).id, parts[0].id));
      if (!next) throw new Error('The rest of the file could not be followed.');
      parts.push(await tx(next));
      if (readInscription(parts).left === read.left) throw new Error('The rest of the file could not be followed.');
    }
  });
  /** True when every byte we were given is the chain's. */
  const proveWhole = async (id) => {
    const [f, read] = [await file(id), await gather(id)];
    const ok = read.body.length === f.bytes.length && read.body.every((b, i) => b === f.bytes[i]);
    f.checked = ok ? 'all' : 'wrong';
    return ok;
  };

  const isText = (type) => /json|text\/plain/i.test(type);
  /** What the resolver asks for: the text of an inscription that may be a site map. */
  const content = async (id) => {
    const f = await file(id);
    return isText(f.type) && f.bytes.length < 800_000 ? words(f.bytes) : null;
  };

  /** What every index says about a name: [{ from, record }], record null when it says nobody holds it. */
  const answers = (name) => once(`name ${name}`, async () => {
    const all = await Promise.all(sources[isHandle(name) ? 'handle' : 'index'].map(async (url) => {
      try {
        const res = await ask(url.replace('{name}', encodeURIComponent(name)));
        if (res.status === 404) return { from: hostOf(url), record: null };
        if (!res.ok) return null;
        const body = await res.json();
        const r = 'record' in body ? body.record : body;
        if (!r) return { from: hostOf(url), record: null };
        return {
          from: hostOf(url),
          record: {
            name: r.name ?? r.handle,
            claim: r.inscription_id,
            owner: r.owner,
            satpoint: r.satpoint,
            config: r.config_inscription_id ?? r.configInscriptionId ?? null,
            records: Object.fromEntries(Object.entries(r.records ?? {}).filter(([, v]) => v !== null && v !== '')),
            configHeight: r.config_height ?? r.configHeight ?? null,
            pending: r.status === 'pending',
          },
          twins: Array.isArray(r.twins) ? r.twins : [],
        };
      } catch {
        return null;
      }
    }));
    const said = all.filter(Boolean);
    if (!said.length) throw new Error('None of the indexes answered. Check your connection, or add another index under “Where to ask”.');
    return said;
  });

  /** What a running page asks about the chain, such as `/r/blockheight`. The host's word, nothing more. */
  const more = async (path) => {
    if (!/^\/r\/[\w@:/-]+$/.test(path)) return { status: 404, type: 'text/plain', bytes: new Uint8Array() };
    for (const url of sources.live) {
      try {
        const res = await ask(url.replace('{path}', path));
        return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
      } catch {
        // The next one may know.
      }
    }
    throw new Error('Nobody asked could answer.');
  };

  return { tx, file, proveWhole, content, answers, more };
}

/** From this block a name's records need the lock that fixes every byte of them (spec §5.8). */
const LOCK_FROM = 6_550_000;

export const isHandle = (name) => name.startsWith('@');

/** An @ handle's body, read like a name's: plain `@jon`, or JSON with `p` "at" (the @ spec §5). */
function handleBody(source) {
  for (const json of [source, looseCommas(source)]) {
    try {
      const v = JSON.parse(json);
      if (!v || typeof v !== 'object' || String(v.p).toLowerCase() !== 'at') return null;
      return v.config && typeof v.config === 'object' && !Array.isArray(v.config) ? { ...v.config, ...v } : v;
    } catch {
      // Not JSON as written.
    }
  }
  return null;
}
const handleOf = (raw) => lowerName(`|${raw}|`).slice(1, -1).replace(/[\uFE0E\uFE0F]/g, '').replace(/^@?/, '@');
function claims(source, name) {
  if (!isHandle(name)) return claimsName(source, name);
  const text = source.replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
  if (!text.trimStart().startsWith('{')) return /^[@\uFF20]/.test(text) && handleOf(text) === name;
  const body = handleBody(text);
  return /^reg(ister)?$/i.test(String(body?.op)) && typeof body.name === 'string' && handleOf(body.name) === name;
}
/** The record inscription of a name, when it is about that name. */
function recordBody(source, name) {
  const body = isHandle(name) ? handleBody(source) : dnsBody(source);
  if (typeof body?.name !== 'string') return null;
  return (isHandle(name) ? handleOf(body.name) : lowerName(body.name)) === name ? body : null;
}

/** Two indexes agree when they name the same claim, holder, record and site. */
export function disagreement(said) {
  const key = ({ record: r }) => (r ? [r.claim, r.owner, r.config, r.records.site ?? '', r.records.url ?? '', r.records.address ?? ''].join(' ') : 'nobody');
  return said.some((s) => key(s) !== key(said[0]));
}

/**
 * Prove what one index said about a name. Each line: { ok, text }. ok: true proved, null could not be checked here,
 * false the index is wrong, and then nothing it said may be shown.
 */
export async function proveName(name, record, reader) {
  const lines = [];
  const { claim, owner, satpoint, config, records } = record;
  if (!INSCRIPTION_ID.test(claim) || !owner) return [{ ok: false, text: 'The index did not say which inscription is the name.' }];
  try {
    const file = await reader.file(claim);
    const ok = claims(words(file.bytes), name);
    lines.push({ ok: ok && file.checked === 'all' ? true : ok ? null : false, text: !ok ? `That inscription does not claim ${name}.` : file.checked === 'all' ? `The inscription that claims ${name} is real.` : `The claim of ${name} could not be checked against the chain.` });
  } catch (e) {
    lines.push({ ok: null, text: `The claim could not be checked. ${e.message}` });
  }
  try {
    const [txid, vout] = String(satpoint).split(':');
    const paid = paysAddress(await reader.tx(txid), Number(vout), owner);
    lines.push({ ok: paid, text: paid ? `The coin that carries it belongs to ${owner}.` : 'The coin that carries it belongs to somebody else.' });
  } catch (e) {
    lines.push({ ok: null, text: `The holder could not be checked. ${e.message}` });
  }
  const shown = records.url || records.site;
  if (!shown) return lines;
  if (!config) return [...lines, { ok: null, text: 'The index did not say which record sets the site.' }];
  try {
    const reveal = await reader.tx(config.slice(0, 64));
    const signed = checkRecordWriter(reveal, await reader.tx(reveal.inputs[0].txid), owner);
    const body = recordBody(words(readInscription(reveal)?.body ?? new Uint8Array()), name);
    if (!signed.signed || !body) {
      return [...lines, { ok: false, text: 'The holder’s key did not sign this record.' }];
    }
    const site = recordText(body, 'site', 'relay', 'insc', 'html');
    const own = site === undefined && parseSiteMap(JSON.stringify(body)) ? config : undefined;
    const setsIt = records.url ? recordText(body, 'url', 'website') !== undefined : (site ?? own)?.trim().toLowerCase() === records.site;
    if (!setsIt) lines.push({ ok: null, text: 'The holder signed the newest record, but an older one set the site.' });
    else if (signed.bound) lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site, every byte of it.' });
    else if (record.configHeight >= LOCK_FROM) lines.push({ ok: false, text: 'The record that sets this site has the older lock. From block 6,550,000 such a record does not count.' });
    else lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site. It uses the older lock, which counts only before block 6,550,000, so its wording rests on that transaction being in an earlier block.' });
  } catch (e) {
    lines.push({ ok: null, text: `The record could not be checked. ${e.message}` });
  }
  return lines;
}

/**
 * Where to pay a name, and whether that is proved. A mistake here costs somebody their DOGE, so only a record that the
 * holder's key signed byte for byte counts as proved.
 */
export async function provePayTo(name, record, reader) {
  const { owner, satpoint, config, records } = record;
  let text = 'This is what the index says. It could not be proved here, so check it with the person you are paying.';
  try {
    if (!records.address || records.address === owner) {
      const [txid, vout] = String(satpoint).split(':');
      const ok = paysAddress(await reader.tx(txid), Number(vout), owner);
      return { address: owner, ok, text: ok ? 'This is the address that holds the name.' : 'The index names the wrong holder. Do not pay.' };
    }
    const reveal = await reader.tx(config.slice(0, 64));
    const signed = checkRecordWriter(reveal, await reader.tx(reveal.inputs[0].txid), owner);
    const body = recordBody(words(readInscription(reveal)?.body ?? new Uint8Array()), name);
    if (signed.bound && body && recordText(body, 'address', 'rev')?.trim() === records.address) {
      return { address: records.address, ok: true, text: 'The holder’s key signed this address, every byte of it.' };
    }
    if (signed.signed) text = 'The holder signed this record with the older lock, which does not protect every letter of it. Check the address with the person you are paying. The holder can fix this by saving the address again.';
  } catch {
    // Then it stays unproved.
  }
  return { address: records.address || owner, ok: null, text };
}

/**
 * What people type or link to: `jon.doge/about`, `@jon`, `doge://jon.doge`, or an inscription id. Gives { name, path } or
 * { id }, with `tail` for what comes after a ? or #.
 */
export function parseAddress(typed) {
  const alone = /^(?:doge:\/\/)?([0-9a-f]{64}i\d+)\/?([?#].*)?$/i.exec(typed.trim());
  if (alone) return { id: alone[1].toLowerCase(), path: '/', ...(alone[2] && { tail: alone[2] }) };
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]+)([^?#]*)([?#]\S*)?/i.exec(typed.trim());
  if (!m || !(/^[@\uFF20]./.test(m[1]) || /[^.]\.[^.]/.test(m[1]))) return null;
  let path = m[2] || '/';
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not encoded.
  }
  return { name: isHandle(lowerName(m[1])) ? handleOf(m[1]) : lowerName(m[1]), path, ...(m[3]?.length > 1 && { tail: m[3] }) };
}

/** An address as people read it. */
export const addressText = ({ id, name, path, tail = '' }) => id ? `${id}${tail}` : `${name}${path === '/' && !tail ? '' : path}${tail}`;

/**
 * Where a link on a page goes: { to } inside this browser, { out } for the ordinary web, or null when it goes nowhere.
 * `doge://jon.doge/about` is another name, and `/content/<id>` an inscription.
 */
export function followLink(ref, from) {
  ref = ref.trim();
  if (/^doge:\/\//i.test(ref)) {
    const at = parseAddress(ref);
    return at && { to: addressText(at) };
  }
  if (/^(https?:|mailto:|dogecoin:)/i.test(ref) || ref.startsWith('//')) {
    const inscribed = /^(?:https?:)?\/\/[^/]+\/content\/([0-9a-f]{64}i\d+)\/?$/i.exec(ref);
    return inscribed ? { to: inscribed[1].toLowerCase() } : { out: ref.startsWith('//') ? `https:${ref}` : ref };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return null;
  const url = new URL(ref, new URL(from.path, 'http://site'));
  const inscribed = INSCRIBED.exec(url.pathname);
  if (inscribed) return { to: inscribed[1].toLowerCase() };
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not encoded.
  }
  return { to: addressText({ ...from, path, tail: `${url.search}${url.hash}` }) };
}

const TYPES = {
  html: 'text/html;charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain;charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', woff2: 'font/woff2', glb: 'model/gltf-binary',
};
/** The ending of a file of this type, to save it under. */
export const endingOf = (type) => Object.keys(TYPES).find((k) => TYPES[k].split(';')[0] === type) ?? 'bin';
export const typeOf = (path) => TYPES[path.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
const INSCRIBED = /^(?:https?:\/\/[^/]+)?\/content\/([0-9a-f]{64}i\d+)\/?$/i;

/**
 * Runs first inside every page, in a frame that may not touch anything of ours. It gives the page what a site expects
 * from a browser: links, a place to save things, and files by path. `$` holds { name, path, tail, host, saved }.
 */
function insidePage($) {
  const up = (m) => parent.postMessage(m, '*');
  const quietly = (f) => {
    try {
      return f();
    } catch {
      return undefined;
    }
  };
  window.dogeSite = Object.freeze({ name: $.name, path: $.path, query: $.tail });
  // The frame has no storage of its own, and just asking for it would stop the page's script.
  const box = (start, keep) => {
    const data = new Map(Object.entries(start));
    let timer;
    const changed = () => {
      if (!keep) return;
      clearTimeout(timer);
      timer = setTimeout(() => up({ dogeSave: Object.fromEntries(data) }), 300);
    };
    const api = {
      getItem: (k) => data.get(String(k)) ?? null,
      setItem: (k, v) => (data.set(String(k), String(v)), changed()),
      removeItem: (k) => (data.delete(String(k)), changed()),
      clear: () => (data.clear(), changed()),
      key: (i) => [...data.keys()][i] ?? null,
    };
    return new Proxy(api, {
      get: (t, k) => (k === 'length' ? data.size : k in t ? t[k] : data.get(String(k))),
      set: (t, k, v) => (t.setItem(k, v), true),
      deleteProperty: (t, k) => (t.removeItem(k), true),
      has: (t, k) => k in t || data.has(String(k)),
      ownKeys: () => [...data.keys()],
      getOwnPropertyDescriptor: (t, k) => (data.has(k) ? { value: data.get(k), enumerable: true, configurable: true, writable: true } : undefined),
    });
  };
  for (const [k, value] of [['localStorage', box($.saved, true)], ['sessionStorage', box({}, false)]]) {
    quietly(() => Object.defineProperty(window, k, { value, configurable: true }));
  }
  quietly(() => Object.defineProperty(document, 'cookie', { get: () => '', set() {}, configurable: true }));

  // Files of this site and inscriptions are asked for through the browser, which checks them.
  let asked = 0;
  const waiting = new Map();
  const ours = (ref) => {
    ref = String(ref);
    if (ref.startsWith($.host)) return `/content/${ref.slice($.host.length)}`;
    return /^([a-z][a-z0-9+.-]*:|\/\/|#|$)/i.test(ref) ? null : ref;
  };
  const get = (ref) => new Promise((done) => {
    waiting.set(++asked, done);
    up({ dogeGet: ref, n: asked });
  });
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data) return;
    if (waiting.has(e.data.n)) {
      e.stopImmediatePropagation();
      waiting.get(e.data.n)(e.data);
      waiting.delete(e.data.n);
    } else if (e.data.dogePrint) {
      e.stopImmediatePropagation();
      print();
    }
  });
  const realFetch = window.fetch;
  window.fetch = async (what, how) => {
    const ref = /^get$/i.test(how?.method ?? what?.method ?? 'get') ? ours(typeof what === 'string' || what instanceof URL ? what : what.url) : null;
    if (ref === null) return realFetch(what, how);
    const got = await get(ref);
    if (!got.status) throw new TypeError('Failed to fetch');
    return new Response(got.bytes, { status: got.status, headers: { 'content-type': got.type } });
  };
  // Pictures and sounds that a script adds later.
  const swap = async (el, ref) => {
    const got = await get(ref);
    if (got.status === 200) el.src = URL.createObjectURL(new Blob([got.bytes], { type: got.type }));
    else el.dispatchEvent(new Event('error'));
  };
  for (const kind of [HTMLImageElement, HTMLMediaElement, HTMLScriptElement, HTMLSourceElement]) {
    const src = Object.getOwnPropertyDescriptor(kind.prototype, 'src');
    Object.defineProperty(kind.prototype, 'src', {
      ...src,
      set(v) {
        const ref = ours(v);
        if (ref) void swap(this, ref);
        else src.set.call(this, v);
      },
    });
  }
  const plainSet = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (k, v) {
    if (/^src$/i.test(k) && /^(IMG|AUDIO|VIDEO|SCRIPT|SOURCE)$/.test(this.tagName) && ours(v)) this.src = v;
    else plainSet.call(this, k, v);
  };

  // Anything that still goes to the host by itself, such as a font named in a script, was not checked. Say so.
  quietly(() => new PerformanceObserver((list) => {
    if (list.getEntries().some((e) => e.name.startsWith($.host))) up({ dogeHost: true });
  }).observe({ type: 'resource', buffered: true }));

  const link = (e) => {
    const a = e.composedPath().find((n) => n.tagName === 'A' || n.tagName === 'a' || n.tagName === 'AREA');
    const ref = a?.getAttribute('href') ?? a?.getAttribute('xlink:href');
    if (!ref || e.defaultPrevented || e.button > 1 || a.hasAttribute('download') || /^(javascript|data|blob):/i.test(ref)) return;
    e.preventDefault();
    if (ref.startsWith('#')) location.hash = ref;
    else up({ dogeOpen: ref, tab: e.button === 1 || e.ctrlKey || e.metaKey || a.target === '_blank' });
  };
  // On the window, so a page's own links and routers get their say first.
  addEventListener('click', link);
  addEventListener('auxclick', link);
  window.open = (ref) => (up({ dogeOpen: String(ref ?? ''), tab: true }), null);
  for (const how of ['pushState', 'replaceState']) {
    const real = history[how];
    history[how] = function (state, title, ref) {
      real.call(history, state, title);
      if (ref) up({ dogePath: String(ref) });
    };
  }
  addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^Key[TWLR]$/.test(e.code)) (e.preventDefault(), up({ dogeKey: e.code }));
  });
  if ($.tail.includes('#')) addEventListener('DOMContentLoaded', () => (location.hash = $.tail.slice($.tail.indexOf('#'))));
}

/**
 * Somebody else's page as a file that stays in its box. Files opened from one disk can share what they save, so without
 * the box a saved page could change the settings of a saved copy of this browser.
 */
export function boxed(html, name) {
  const safe = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(name)}</title><style>html,body{margin:0;height:100%}iframe{border:0;display:block;width:100%;height:100%}</style><iframe sandbox="allow-scripts allow-forms allow-modals" referrerpolicy="no-referrer" srcdoc="${safe(html)}"></iframe>`;
}

const dataUrl = (type, bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type.replace(/\s/g, '')};base64,${btoa(s)}`;
};
const IMPORTS = /(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:\.{0,2}\/)[^"'\n]+)\2/g;

/**
 * One HTML page of a site, with everything it links to inside it, ready for a sandboxed frame. `fileAt` finds files of
 * the site by path and `used` collects them. `load` gives a running page more of them.
 */
export async function packPage(html, at, { fileAt, reader, contentHost, used, parse, saved = {} }) {
  const host = contentHost.replace(/\{id\}.*$/, '');
  const { path } = at;
  const doc = parse(html);
  const base = new URL(path, 'http://site');
  const target = (ref, from = base) => {
    if (!ref || /^(#|data:|blob:|mailto:|javascript:)/i.test(ref)) return null;
    const inscribed = INSCRIBED.exec(ref);
    if (inscribed) return { id: inscribed[1].toLowerCase() };
    const url = new URL(ref, from);
    if (url.host !== 'site') return null;
    let where = url.pathname;
    try {
      where = decodeURIComponent(where);
    } catch {
      // Not encoded.
    }
    return { path: where };
  };
  const load = async (ref, from) => {
    const t = target(ref, from);
    const id = t && (t.id ?? (await fileAt(t.path)));
    if (!id) return null;
    const f = await reader.file(id);
    used.set(id, f);
    return { ...f, at: t.path, type: f.type || typeOf(t.path ?? '') };
  };
  const packCss = async (css, from) => {
    const refs = [...new Set([...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]))];
    for (const m of css.matchAll(/@import\s+(['"])([^'"]+)\1/g)) refs.push(m[2]);
    for (const ref of refs) {
      const f = await load(ref, from).catch(() => null);
      if (!f) continue;
      const inner = /css/i.test(f.type) && f.at ? new TextEncoder().encode(await packCss(words(f.bytes), new URL(f.at, base))) : f.bytes;
      css = css.replaceAll(ref, dataUrl(f.type, inner));
    }
    return css;
  };
  // Modules import each other by path. A frame has no paths, so each becomes a link that holds the whole file.
  const packed = new Map();
  const packJs = async (js, from, inside = []) => {
    for (const ref of new Set([...js.matchAll(IMPORTS)].map((m) => m[3]))) {
      const key = target(ref, from)?.id ?? new URL(ref, from).pathname;
      if (inside.includes(key)) continue;
      if (!packed.has(key)) {
        packed.set(key, load(ref, from).then(async (f) => f && dataUrl('text/javascript;charset=utf-8', new TextEncoder().encode(
          await packJs(words(f.bytes), f.at ? new URL(f.at, base) : base, [...inside, key])))).catch(() => null));
      }
      const url = await packed.get(key);
      if (url) js = js.replace(IMPORTS, (all, lead, q, r) => (r === ref ? `${lead}${q}${url}${q}` : all));
    }
    return js;
  };

  const jobs = [];
  for (const [select, attr] of [['img,script,audio,video,source,embed,track,input', 'src'], ['link', 'href'], ['video', 'poster'], ['image', 'href']]) {
    for (const el of doc.querySelectorAll(select)) {
      const ref = el.getAttribute(attr);
      if (!ref) continue;
      jobs.push(load(ref).then(async (f) => {
        if (!f) return;
        const from = f.at ? new URL(f.at, base) : base;
        if (select === 'link' && /stylesheet/i.test(el.getAttribute('rel') ?? '')) {
          el.setAttribute(attr, dataUrl('text/css;charset=utf-8', new TextEncoder().encode(await packCss(words(f.bytes), from))));
        } else if (el.getAttribute('type') === 'module') {
          el.setAttribute(attr, dataUrl('text/javascript;charset=utf-8', new TextEncoder().encode(await packJs(words(f.bytes), from))));
        } else el.setAttribute(attr, dataUrl(f.type, f.bytes));
        el.removeAttribute('srcset');
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      }).catch(() => undefined));
    }
  }
  for (const el of doc.querySelectorAll('style')) jobs.push(packCss(el.textContent, base).then((css) => (el.textContent = css)));
  for (const el of doc.querySelectorAll('script:not([src])')) {
    const type = el.getAttribute('type') ?? '';
    if (type === 'module') jobs.push(packJs(el.textContent, base).then((js) => (el.textContent = js.replace(/<\/script/gi, '<\\/script'))));
    if (type === 'importmap') {
      jobs.push((async () => {
        const map = JSON.parse(el.textContent);
        for (const [k, ref] of Object.entries(map.imports ?? {})) {
          const f = await load(ref);
          if (f) map.imports[k] = dataUrl('text/javascript;charset=utf-8', new TextEncoder().encode(await packJs(words(f.bytes), f.at ? new URL(f.at, base) : base)));
        }
        el.textContent = JSON.stringify(map).replace(/</g, '\\u003c');
      })().catch(() => undefined));
    }
  }
  await Promise.all(jobs);

  const rules = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: ${host}; style-src 'unsafe-inline' data: blob: ${host}; img-src data: blob: ${host}; media-src data: blob: ${host}; font-src data: blob: ${host}; connect-src data: blob: ${host}; frame-src data: blob: ${host}; worker-src blob: data:; form-action 'none'; base-uri 'none'`;
  const about = { name: at.name ?? at.id, path, tail: at.tail ?? '', host, saved };
  const start = `(${insidePage})(${JSON.stringify(about).replace(/</g, '\\u003c')})`;
  // Only now, so what was packed above was looked up by its own address.
  const body = doc.documentElement.outerHTML.replace(/(["'`(=])\/content\/(?=[0-9a-f]{64}i\d)/gi, `$1${host}`);
  const icon = doc.querySelector('link[rel~=icon]')?.getAttribute('href') ?? '';
  return {
    html: `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}"><script>${start}<\/script>${body}`,
    // The same page without us, to keep on a disk.
    save: boxed(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}">${body}`, at.name ?? at.id),
    title: (doc.querySelector('title')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
    icon: icon.startsWith('data:image/') ? icon : '',
    load,
  };
}

/** Other names that look exactly like this one (spec §6.1): what the indexes say, and the plain spelling, asked for here. */
async function twinsOf(name, said, reader) {
  const look = lookKey(name);
  const found = new Set(said.flatMap((s) => s.record?.twins ?? []).filter((t) => typeof t === 'string' && lookKey(t) === look));
  if (look !== name && !found.has(look)) {
    const plain = await reader.answers(look).catch(() => []);
    if (plain.some((s) => s.record)) found.add(look);
  }
  found.delete(name);
  return [...found];
}

/** Opens an address: the result of the resolver, with proof. Throws when nothing could be read. */
export async function openAddress(address, reader, choose = 0) {
  // An inscription by its id. It proves itself, and nobody has to be asked who holds it.
  if (address.id) return { kind: 'page', id: address.id, said: [], proofs: [], twins: [], wrong: false };
  const said = await reader.answers(address.name);
  if (!choose && disagreement(said)) return { kind: 'disagree', name: address.name, said };
  const pick = Math.max(0, choose - 1);
  const known = new Map([[address.name, said[pick]]]);
  const records = async (name) => {
    if (!known.has(name)) {
      const other = await reader.answers(name);
      // An alias whose holder the indexes argue about lends nothing.
      known.set(name, disagreement(other) ? { record: null } : other[0]);
    }
    const { record } = known.get(name);
    if (!record) return null;
    const { url, site, cname, ...rest } = record.records;
    return { ...rest, ...(url && { url }), ...(site && { site }), ...(cname && { cname }), owner: record.owner };
  };
  const shown = await openName(address.name, address.path, { records, content: reader.content });
  const proofs = [];
  for (const name of new Set([shown.name, shown.from ?? shown.name])) {
    const { record } = known.get(name);
    if (record) proofs.push({ name, lines: await proveName(name, record, reader) });
  }
  const site = known.get(shown.from)?.record?.records.site;
  const twins = await twinsOf(address.name, said, reader);
  return { ...shown, record: said[pick].record, said, proofs, site, twins, wrong: proofs.some((p) => p.lines.some((l) => l.ok === false)) };
}

/** Finds files of the site that is open, by path. `pages` lists the paths its map names. */
export async function siteFiles(site, reader) {
  const source = site ? await reader.content(site) : null;
  const map = source === null ? null : parseSiteMap(source);
  return { fileAt: (path) => (map ? findFile(map, path, reader.content) : null), pages: map ? [...map.files.keys()].filter((p) => !p.endsWith('/*')) : [] };
}

/** Files from somebody's own disk as a site, to see it here before it is inscribed. `files`: [{ path, bytes }]. */
export function localSite(files, reader) {
  const top = files[0]?.path.split('/')[0];
  const nested = files.every((f) => f.path.startsWith(`${top}/`));
  const at = new Map(files.map((f) => [`/${nested ? f.path.slice(top.length + 1) : f.path}`, f.bytes]));
  if (at.size === 1) at.set('/', [...at.values()][0]);
  const map = { files: new Map([...at.keys()].map((p) => [p, `disk:${p}`])), entry: null };
  const only = [...at.keys()][0];
  return {
    pages: [...at.keys()],
    fileAt: (path) => findFile(map, path, reader.content),
    reader: {
      ...reader,
      file: async (id) => {
        if (!id.startsWith('disk:')) return reader.file(id);
        const path = id.slice(5);
        return { id, type: typeOf(path === '/' ? only : path), bytes: at.get(path), checked: 'disk' };
      },
    },
  };
}

/** What the address of each kind of source has to have in it, to be filled in. */
export const HOLES = { index: '{name}', handle: '{name}', tx: '{txid}', next: '{txid}', live: '{path}', content: '{id}' };
export const goodSource = (kind, url) => typeof url === 'string' && url.length < 300 && /^https?:\/\/[^\s"'<>;,]+$/.test(url) && url.includes(HOLES[kind]);

/** The sources with a suggestion added to them. What was there stays, and is asked first. */
export function withIndex(sources, offer) {
  return Object.fromEntries(Object.entries(sources).map(([kind, urls]) => [kind, offer[kind] && !urls.includes(offer[kind]) ? [...urls, offer[kind]] : urls]));
}

/** The news, or null when there is none or anything about it is not proved. */
export async function readNews(reader, open = openAddress) {
  const r = await open(parseAddress(NEWS.page), reader);
  if (r.kind !== 'page' || r.wrong || r.from !== r.name || r.record?.owner !== NEWS.from) return null;
  if (!r.proofs.every((p) => p.lines.every((l) => l.ok))) return null;
  const file = await reader.file(r.id);
  if (file.checked !== 'all') return null;
  let said;
  try {
    said = JSON.parse(words(file.bytes));
  } catch {
    return null;
  }
  const text = (v, most) => String(v ?? '').slice(0, most);
  const offers = (Array.isArray(said?.indexes) ? said.indexes : []).slice(0, 12).map((o) => ({
    title: text(o?.title, 60),
    about: text(o?.about, 160),
    ...Object.fromEntries(Object.keys(HOLES).filter((k) => goodSource(k, o?.[k]) && o[k].startsWith('https:')).map((k) => [k, o[k]])),
  }));
  return {
    indexes: offers.filter((o) => o.title && Object.keys(HOLES).some((k) => o[k])),
    browser: /^[0-9a-f]{64}i\d+$/.test(said?.browser ?? '') ? said.browser : null,
    places: (Array.isArray(said?.places) ? said.places : [])
      .filter((p) => typeof p?.open === 'string' && parseAddress(p.open))
      .slice(0, 24)
      .map((p) => ({ to: addressText(parseAddress(p.open)), title: text(p.title, 60), about: text(p.about, 80) })),
  };
}
