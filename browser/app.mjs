// The Doge browser: one page that opens Dogecoin names and checks what it shows. `build.mjs` packs it into one file.
import { openName, parentOf, parseSiteMap, payTo, findFile } from '../reference/resolve.mjs';
import { isDogecoinAddress, checkRecordWriter, claimsName, dnsBody, lookKey, looseCommas, lowerName, paysAddress, readInscription, readTx, recordText } from '../reference/verify.mjs';

/** The number of this file. News about a newer one has to have a higher number. */
export const VERSION = 1;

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
  // Whether a coin was spent since. On purpose not the index's own word: an old answer would show who held a name before.
  spent: ['https://api.blockcypher.com/v1/doge/main/txs/{txid}?outstart={vout}&limit=1', 'https://api.blockchair.com/dogecoin/dashboards/transaction/{txid}#{vout}'],
  // Facts about the chain that a running page asks for, such as /r/blockheight.
  live: ['https://doginals.lol/api/indexer{path}'],
  // Files too big for one transaction.
  content: ['https://doginals.lol/content/{id}', 'https://cdn.doggy.market/content/{id}'],
};
/**
 * Where news about this browser comes from: a page on a name, and the address that has to hold the name and sign it.
 * If the name is ever sold, the buyer can't use it. News never changes a copy by itself. It is a JSON file:
 * { "version": 2, "browser": "<inscription id of that version>", "places": [{ "open": "wizard.dog", "title": "…", "about": "…" }],
 *   "offers": [{ "title": "…", "about": "…", "index": "https://…/{name}", "handle": "https://…/{name}" },
 *              { "title": "…", "id": "<inscription id of an add-on>", "opens": ["model/*"] }, { "title": "…", "search": "find.doge/?q={words}" }] }
 * An offer is a suggestion. It does nothing until the visitor adds it.
 */
export const NEWS = { page: 'wizard.dog/browser.json', from: 'DDMg44HLnLCHsjdviuxfLsqvUJUG7Rmrat' };
const INSCRIPTION_ID = /^[0-9a-f]{64}i\d+$/;
const WAIT = 20_000;
/** Explorers that are free to use allow about a hundred questions an hour, so the longest files are not followed. */
const MOST_STEPS = 60;
/** An index that lists them all at once costs one question, so then only the size counts. */
const MOST_PARTS = 10_000;
const MOST_BYTES = 60_000_000;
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
  /** One question, asked again when the connection drops. It gives up when nothing arrives for a while. */
  const ask = async (url, how = {}) => {
    for (let tries = 2; ;) {
      const stop = new AbortController();
      let timer;
      const alive = () => {
        clearTimeout(timer);
        timer = setTimeout(() => stop.abort(), WAIT);
      };
      try {
        alive();
        const res = await get(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer', ...how });
        const pieces = [];
        let size = 0;
        const from = res.body?.getReader();
        while (from) {
          const { done, value } = await from.read();
          if (done) break;
          alive();
          pieces.push(value);
          size += value.length;
          if (size > MOST_BYTES) stop.abort();
          stop.signal.throwIfAborted();
        }
        const bytes = new Uint8Array(size);
        pieces.reduce((at, piece) => (bytes.set(piece, at), at + piece.length), 0);
        return { ok: res.ok, status: res.status, type: res.headers.get('content-type') ?? '', bytes, json: () => JSON.parse(words(bytes)) };
      } catch (e) {
        if (!--tries || stop.signal.aborted) throw e;
        await new Promise((done) => setTimeout(done, 300));
      } finally {
        clearTimeout(timer);
      }
    }
  };
  /** Who holds something can change any minute, so the answer never comes from the cache of the browser around this one. */
  const NOW = { cache: 'no-store' };
  /** What this device kept. Its storage may stall, and then the network is asked. */
  const shelved = async (key) => {
    try {
      return await Promise.race([shelf.get(key), new Promise((_, no) => setTimeout(no, 1_000))]);
    } catch {
      return undefined;
    }
  };

  /** A transaction whose bytes hash to the id, from whoever has it. */
  const tx = (txid) => once(`tx ${txid}`, async () => {
    try {
      const found = readTx(await shelved(txid));
      if (found.id === txid) return found;
    } catch {
      // Not kept here yet.
    }
    for (const url of sources.tx) {
      try {
        const res = await ask(url.replace('{txid}', txid));
        if (!res.ok) continue;
        const body = words(res.bytes);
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
        const { bytes } = res;
        // The start of a big file is known from the chain. A host that sends another one is wrong about this file.
        if (first && !first.body.every((b, i) => b === bytes[i])) continue;
        return { id, type: first?.type || res.type, bytes, checked: first ? 'start' : 'no' };
      } catch {
        // The next one may have it.
      }
    }
    // No host has it. The chain does: put it together from its transactions.
    const whole = first && (await gather(id).catch(() => null));
    if (whole) return { id, type: whole.type, bytes: whole.body, checked: 'all' };
    throw new Error(`Nobody asked has the file ${id.slice(0, 8)}…`);
  });

  const askNext = (url, about) => once(`next ${url} ${about}`, async () => {
    const res = await ask(url.replace('{txid}', about));
    if (!res.ok) throw new Error('no answer');
    return res.json();
  });
  /** The transaction a big file goes on in. A wrong answer is no use to anyone: the next piece has to spend this one. */
  const after = async (txid, first) => {
    for (const url of sources.next) {
      // An index can list every part at once. An explorer knows one step at a time.
      for (const about of new Set([first, txid])) {
        try {
          const said = await askNext(url, about);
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
    const start = id.slice(0, 64);
    const lists = [() => shelved(`parts ${start}`), ...sources.next.map((url) => async () => (await askNext(url, start)).txids)];
    for (const list of lists) {
      try {
        const ids = await list();
        if (!Array.isArray(ids) || ids[0] !== start || ids.length > MOST_PARTS || !ids.every((t) => /^[0-9a-f]{64}$/.test(t))) continue;
        const read = readInscription(await several(ids, tx));
        if (!read || read.left) continue;
        shelf?.put(`parts ${start}`, ids);
        return read;
      } catch {
        // Another one may know better.
      }
    }
    // Nobody has the whole list. Then one step at a time.
    const parts = [await tx(start)];
    for (;;) {
      const read = readInscription(parts);
      if (!read.left) return read;
      const next = parts.length < MOST_STEPS && (await after(parts.at(-1).id, parts[0].id));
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
    const said = isText(f.type) && f.bytes.length < 800_000 ? words(f.bytes) : null;
    // A map says which files are the site, so a host that changes one could show other pages. It is checked to its end first.
    if (f.checked === 'start' && said && parseSiteMap(said) && (await proveWhole(id).catch(() => null)) === false) {
      throw new Error('The list of this site’s pages does not match the chain. The host sent something else.');
    }
    return said;
  };

  /** Whether a coin was spent since: true, false, or null when nobody asked could say. */
  const spent = (txid, vout) => once(`spent ${txid} ${vout}`, async () => {
    if (!/^[0-9a-f]{64}$/.test(txid) || !Number.isInteger(vout)) throw new Error('Not a coin.');
    for (const url of sources.spent ?? []) {
      try {
        const res = await ask(url.replace('{txid}', txid).replace('{vout}', vout), NOW);
        if (!res.ok) continue;
        const said = res.json();
        const out = said.data?.[txid]?.outputs?.find((o) => o.index === vout);
        const answer = said.outputs?.[0] ? Boolean(said.outputs[0].spent_by) : (out?.is_spent ?? said.spent);
        if (typeof answer === 'boolean') return answer;
      } catch {
        // The next one may know.
      }
    }
    throw new Error('Nobody could say.');
  }).catch(() => null);

  /** What an index says happened to a name: [{ type, inscriptionId, height, timestamp }], oldest first. */
  const past = (name) => once(`past ${name}`, async () => {
    for (const url of sources[isHandle(name) ? 'handle' : 'index']) {
      try {
        const res = await ask(`${url.replace('{name}', encodeURIComponent(name))}/history`);
        const { events } = res.ok ? res.json() : {};
        if (Array.isArray(events)) return events;
      } catch {
        // The next one may know.
      }
    }
    throw new Error('None of the indexes could say what this name was before.');
  });

  /** What every index says about a name: [{ from, record }], record null when it says nobody holds it. */
  const answers = async (name) => {
    const said = await told(name);
    const parent = parentOf(name);
    if (!parent) return said;
    // Whoever holds the parent wrote the subname, so its answer is only worth something with the parent's beside it.
    const above = await told(parent);
    return said.map((s) => {
      const up = above.find((a) => a.from === s.from)?.record;
      if (!s.record || !up) return { ...s, record: null };
      const { claim, owner, satpoint, pending } = up;
      return { ...s, record: { ...s.record, name, parent, claim, owner, satpoint, pending } };
    });
  };
  const told = (name) => once(`name ${name}`, async () => {
    const all = await Promise.all(sources[isHandle(name) ? 'handle' : 'index'].map(async (url) => {
      try {
        const res = await ask(url.replace('{name}', encodeURIComponent(name)), NOW);
        if (res.status === 404) return { from: hostOf(url), record: null };
        if (!res.ok) return null;
        const body = res.json();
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
    if (said.length) {
      shelf?.put(`name ${name}`, { at: Date.now(), said });
      return said;
    }
    // Without a connection, or without an index: what was true the last time.
    const before = await shelved(`name ${name}`);
    if (before?.said?.length) return before.said.map((s) => ({ ...s, old: before.at }));
    throw new Error('None of the indexes answered. Check your connection, or add another index under “Where to ask”.');
  });

  /** What a running page asks about the chain, such as `/r/blockheight`. The host's word, nothing more. */
  const more = async (path) => {
    if (!/^\/r\/[\w@:/.%~-]+$/.test(path) || /\.\.|%2e|%2f|%5c/i.test(path)) return { status: 404, type: 'text/plain', bytes: new Uint8Array() };
    for (const url of sources.live) {
      try {
        const res = await ask(url.replace('{path}', path));
        return { status: res.status, type: res.type, bytes: res.bytes };
      } catch {
        // The next one may know.
      }
    }
    throw new Error('Nobody asked could answer.');
  };

  return { tx, file, proveWhole, content, answers, spent, past, more };
}

/** Runs a few at a time, and keeps the order. */
async function several(list, run) {
  const out = [];
  let at = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (at < list.length) {
      const i = at++;
      try {
        out[i] = await run(list[i]);
      } catch (e) {
        at = list.length;
        throw e;
      }
    }
  }));
  return out;
}
/** What `run` says, or null when it takes too long. */
const soon = (run, ms) => Promise.race([run, new Promise((done) => setTimeout(done, ms, null))]);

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

/** The site a record sets. A record that is a site map itself is its own site. */
const siteIn = (body, id) => (recordText(body, 'site', 'relay', 'insc', 'html') ?? (parseSiteMap(JSON.stringify(body)) ? id : undefined))?.trim().toLowerCase();

/**
 * The sites a name has shown, newest first: [{ site, height, at }]. Which records there are is the index's word. What
 * each one says is read from the chain, and an inscription can't change, so an old site opens the way it was.
 */
export async function olderSites(name, reader) {
  const sites = [];
  const events = (await reader.past(name)).filter((e) => INSCRIPTION_ID.test(e?.inscriptionId ?? '')).slice(-80);
  const files = await several(events, (e) => reader.file(e.inscriptionId).catch(() => null));
  for (const [i, e] of events.entries()) {
    const file = files[i];
    const body = file && recordBody(words(file.bytes), name);
    const site = body && siteIn(body, e.inscriptionId);
    if (INSCRIPTION_ID.test(site ?? '') && site !== sites.at(-1)?.site) sites.push({ site, height: Number(e.height) || 0, at: Number(e.timestamp) * 1000 || 0 });
  }
  return sites.reverse();
}

/**
 * Prove what one index said about a name. Each line: { ok, text }. ok: true proved, null could not be checked here,
 * false the index is wrong, and then nothing it said may be shown.
 */
export async function proveName(name, record, reader) {
  const lines = [];
  const { claim, owner, satpoint, config, records } = record;
  const held = record.parent ?? name;
  if (!INSCRIPTION_ID.test(claim) || !owner) return [{ ok: false, text: 'The index did not say which inscription is the name.' }];
  try {
    const file = await reader.file(claim);
    const ok = claims(words(file.bytes), held);
    lines.push({ ok: ok && file.checked === 'all' ? true : ok ? null : false, text: !ok ? `That inscription does not claim ${held}.` : file.checked === 'all' ? `The inscription that claims ${held} is real.` : `The claim of ${held} could not be checked against the chain.` });
  } catch (e) {
    lines.push({ ok: null, text: `The claim could not be checked. ${e.message}` });
  }
  try {
    const [txid, vout] = String(satpoint).split(':');
    const paid = paysAddress(await reader.tx(txid), Number(vout), owner);
    lines.push({ ok: paid, text: paid ? `The coin that carries it was paid to ${owner}.` : 'The coin that carries it belongs to somebody else.' });
  } catch (e) {
    lines.push({ ok: null, text: `The holder could not be checked. ${e.message}` });
  }
  const shown = records.site || records.url;
  if (!shown) return lines;
  if (!config) return [...lines, { ok: null, text: 'The index did not say which record sets the site.' }];
  try {
    const reveal = await reader.tx(config.slice(0, 64));
    const signed = checkRecordWriter(reveal, await reader.tx(reveal.inputs[0].txid), owner);
    const body = recordBody(words(readInscription(reveal)?.body ?? new Uint8Array()), name);
    if (!signed.signed || !body) {
      return [...lines, { ok: false, text: 'The holder’s key did not sign this record.' }];
    }
    const site = siteIn(body, config);
    const url = recordText(body, 'url', 'website')?.trim();
    // What the newest record says is what counts. An index that names this record and tells something else is wrong.
    const wrong = (said, told, valid) => said !== undefined && (said === '' || valid.test(said)) && said !== (told ?? '');
    if (wrong(site, records.site?.toLowerCase(), /^[0-9a-f]{64}i(0|[1-9]\d{0,9})$/) || (url === undefined || new TextEncoder().encode(url).length <= 512) && wrong(url, records.url, /^https?:\/\/[^/\s]\S*$/i)) {
      return [...lines, { ok: false, text: 'The index says something else than the record the holder signed.' }];
    }
    if (records.site ? site !== records.site.toLowerCase() : url !== records.url) lines.push({ ok: null, text: 'The holder signed the newest record, but an older one set the site.' });
    else if (signed.bound) lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site, every byte of it.' });
    else if (record.parent || record.configHeight >= LOCK_FROM) lines.push({ ok: false, text: 'The record that sets this site has the older lock. From block 6,550,000 such a record does not count.' });
    else lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site. It uses the older lock, which counts only before block 6,550,000, so its wording rests on that transaction being in an earlier block.' });
    // Beside a site, the link to an ordinary website is only an offer, so an older record that set it is no warning.
    if (records.site && records.url && url === records.url) lines.push({ ok: true, link: true, text: 'The same record sets the link to its ordinary website.' });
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
  if (!payTo(name, records, owner)) return { address: '', ok: false, text: `${name} has no address of its own, so there is nothing to pay. Ask whoever holds ${record.parent}. Do not guess.` };
  const [txid, vout] = String(satpoint).split(':');
  // An old answer would name whoever held it before, with every signature right. So somebody else is asked about the coin.
  const gone = await soon(reader.spent(txid, Number(vout)), 8_000);
  if (gone) return { address: '', ok: false, text: 'The coin that carries this name has moved, so somebody else may hold it now. Do not pay yet. Reload in a few minutes.' };
  const sure = (address, said) => (gone === false ? { address, ok: true, text: `${said} The coin that carries the name has not moved since, says an explorer that is not the index.` }
    : { address, ok: null, text: `${said} But nobody else could be asked whether the name was sold since. Check with the person you are paying.` });
  let text = 'This is what the index says. It could not be proved here, so check it with the person you are paying.';
  try {
    if (!record.parent && (!records.address || records.address === owner)) {
      if (paysAddress(await reader.tx(txid), Number(vout), owner)) return sure(owner, 'This is the address that holds the name.');
      return { address: '', ok: false, text: 'The index names the wrong holder. Do not pay.' };
    }
    const reveal = await reader.tx(config.slice(0, 64));
    const signed = checkRecordWriter(reveal, await reader.tx(reveal.inputs[0].txid), owner);
    const body = recordBody(words(readInscription(reveal)?.body ?? new Uint8Array()), name);
    const written = body && recordText(body, 'address', 'rev')?.trim();
    if (signed.bound && written === records.address) {
      return sure(records.address, 'The holder’s key signed this address, every byte of it.');
    }
    if (signed.bound && (written === '' || isDogecoinAddress(written ?? ''))) return { address: '', ok: false, text: 'The index gives another address than the one the holder signed. Do not pay.' };
    if (signed.signed && !signed.bound) text = 'The holder signed this record with the older lock, which does not protect every letter of it. Check the address with the person you are paying. The holder can fix this by saving the address again.';
  } catch {
    // Then it stays unproved.
  }
  return { address: payTo(name, records, owner), ok: null, text };
}

/**
 * What people type or link to: `jon.doge/about`, `@jon`, `doge://jon.doge`, or an inscription id. Gives { name, path } or
 * { id, path }, with `tail` for what comes after a ? or #.
 */
export function parseAddress(typed) {
  const plain = (path) => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  };
  const alone = /^(?:doge:\/\/)?([0-9a-f]{64}i\d+)(\/[^?#]*)?([?#].*)?$/i.exec(typed.trim());
  if (alone) return { id: alone[1].toLowerCase(), path: plain(alone[2] ?? '/'), ...(alone[3]?.length > 1 && { tail: alone[3] }) };
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]+)([^?#]*)([?#]\S*)?/i.exec(typed.trim());
  if (!m || !(/^[@\uFF20]./.test(m[1]) || /[^.]\.[^.]/.test(m[1]))) return null;
  const path = plain(m[2] || '/');
  return { name: isHandle(lowerName(m[1])) ? handleOf(m[1]) : lowerName(m[1]), path, ...(m[3]?.length > 1 && { tail: m[3] }) };
}

/** An address as people read it. */
export const addressText = ({ id, name, path, tail = '' }) => `${id ?? name}${path === '/' && (id || !tail) ? '' : path}${tail}`;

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
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', woff2: 'font/woff2', glb: 'model/gltf-binary', gltf: 'model/gltf+json', mid: 'audio/midi', midi: 'audio/midi', pdf: 'application/pdf', md: 'text/plain;charset=utf-8',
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
  // Every file of this site has an address that starts with $.site, so paths work the way they do on a server.
  // A viewer may forbid that. Then short paths still work.
  const start = document.baseURI.startsWith($.site) ? document.baseURI : new URL($.path, $.site).href;
  const ours = (ref) => {
    ref = String(ref ?? '').trim();
    if (!ref || ref.startsWith('#')) return null;
    const { href } = quietly(() => new URL(ref, start)) ?? { href: '' };
    if (href.startsWith($.host)) return `/content/${href.slice($.host.length)}`;
    return href.startsWith(`${$.site}/`) ? href.slice($.site.length) : null;
  };
  const short = (ref) => (String(ref).startsWith(`${$.site}/`) ? String(ref).slice($.site.length) : String(ref));
  const get = (ref, as = '') => new Promise((done) => {
    waiting.set(++asked, done);
    up({ dogeGet: ref, n: asked, as });
  });
  const urlOf = (got) => URL.createObjectURL(new Blob([got.bytes], { type: got.type }));
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data) return;
    if (waiting.has(e.data.n)) {
      e.stopImmediatePropagation();
      waiting.get(e.data.n)(e.data);
      waiting.delete(e.data.n);
    } else if (e.data.dogePrint) {
      e.stopImmediatePropagation();
      print();
    } else if (e.data.dogeRead) {
      e.stopImmediatePropagation();
      up({ dogeText: document.body.innerText.slice(0, 100_000) });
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
  const old = XMLHttpRequest.prototype;
  const [realOpen, realSend, later] = [old.open, old.send, new WeakMap()];
  old.open = function (how, ref, wait = true, ...more) {
    const mine = wait && /^get$/i.test(how) ? ours(ref) : null;
    later.set(this, mine);
    return realOpen.call(this, how, mine ? 'data:,' : ref, wait, ...more);
  };
  old.send = function (body) {
    const ref = later.get(this);
    if (!ref) return realSend.call(this, body);
    void get(ref).then((got) => {
      realOpen.call(this, 'GET', got.status === 200 ? urlOf(got) : 'blob:none', true);
      realSend.call(this);
    });
  };
  // Pictures, sounds, scripts and styles that a script adds later.
  const newest = new WeakMap();
  const plainSet = Element.prototype.setAttribute;
  const swap = async (el, key, ref) => {
    newest.set(el, ref);
    const got = await get(ref, el.tagName === 'LINK' ? 'css' : el.tagName === 'SCRIPT' ? 'js' : '');
    if (newest.get(el) !== ref) return;
    if (got.status === 200) plainSet.call(el, key, urlOf(got));
    else el.dispatchEvent(new Event('error'));
  };
  const LOADS = { IMG: 'src', AUDIO: 'src', VIDEO: 'src', SOURCE: 'src', SCRIPT: 'src', INPUT: 'src', LINK: 'href' };
  for (const [kind, key] of [[HTMLImageElement, 'src'], [HTMLMediaElement, 'src'], [HTMLScriptElement, 'src'], [HTMLSourceElement, 'src'], [HTMLLinkElement, 'href']]) {
    const was = Object.getOwnPropertyDescriptor(kind.prototype, key);
    Object.defineProperty(kind.prototype, key, {
      ...was,
      set(v) {
        const ref = ours(v);
        if (ref) void swap(this, key, ref);
        else {
          newest.delete(this);
          was.set.call(this, v);
        }
      },
    });
  }
  Element.prototype.setAttribute = function (k, v) {
    if (LOADS[this.tagName] === String(k).toLowerCase() && ours(v)) this[k.toLowerCase()] = v;
    else plainSet.call(this, k, v);
  };
  window.Audio = function (ref) {
    const a = document.createElement('audio');
    a.preload = 'auto';
    if (ref !== undefined) a.src = ref;
    return a;
  };
  window.Audio.prototype = HTMLAudioElement.prototype;
  // What a script writes into the page as text.
  const mend = (el) => {
    const key = LOADS[el.tagName];
    const ref = key && el.tagName !== 'SCRIPT' && ours(el.getAttribute(key));
    if (ref && newest.get(el) !== ref) void swap(el, key, ref);
    const set = el.getAttribute('srcset');
    const best = set && !set.startsWith('data:') && ours(set.split(',').at(-1).trim().split(/\s/)[0]);
    if (best) {
      el.removeAttribute('srcset');
      void swap(el, el.tagName === 'SOURCE' ? 'srcset' : 'src', best);
    }
    const back = el.style?.backgroundImage;
    const picture = back?.includes('url(') && /url\(["']?([^"')]+)/.exec(back)[1];
    const mine = picture && ours(picture);
    if (mine) void get(mine).then((got) => got.status === 200 && el.style.backgroundImage === back && (el.style.backgroundImage = back.replace(picture, urlOf(got))));
  };
  let title = '';
  new MutationObserver((list) => {
    if (document.title !== title) up({ dogeTitle: (title = document.title) });
    for (const { type, target, addedNodes } of list) {
      for (const el of type === 'attributes' ? [target] : addedNodes) {
        if (el.nodeType !== 1) continue;
        mend(el);
        if (type !== 'attributes') el.querySelectorAll('[src],[srcset],link[href],[style*="url("]').forEach(mend);
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'href', 'style'] });
  // A worker starts at once, and its file has to be asked for first. So it starts empty and keeps its mail until then.
  const RealWorker = window.Worker;
  window.Worker = function (ref, how) {
    const mine = ours(ref);
    if (!mine) return new RealWorker(ref, how);
    const start = `const q=[],keep=(e)=>{e.stopImmediatePropagation();q.push(e)};addEventListener('message',async(e)=>{e.stopImmediatePropagation();addEventListener('message',keep);await ${how?.type === 'module' ? 'import(e.data)' : 'importScripts(e.data)'};removeEventListener('message',keep);for(const m of q)dispatchEvent(new MessageEvent('message',{data:m.data,ports:m.ports}))},{once:true})`;
    const w = new RealWorker(URL.createObjectURL(new Blob([start], { type: 'text/javascript' })), how);
    const send = w.postMessage.bind(w);
    let mail = [];
    w.postMessage = (...m) => (mail ? mail.push(m) : send(...m));
    void get(mine, 'js').then((got) => {
      if (got.status !== 200) return w.dispatchEvent(new Event('error'));
      send(urlOf(got));
      for (const m of mail) send(...m);
      mail = null;
    });
    return w;
  };
  window.Worker.prototype = RealWorker?.prototype;
  // Calls between browsers go around every rule about where a page may send things.
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) quietly(() => Object.defineProperty(window, k, { value: undefined }));

  // For whoever makes the site: what went wrong on it.
  const log = (text) => up({ dogeLog: String(text).slice(0, 300) });
  addEventListener('error', (e) => log(e.message ? `${e.message}${e.lineno ? ` (line ${e.lineno})` : ''}` : `Did not load: ${String(e.target?.tagName).toLowerCase()} ${String(e.target?.getAttribute?.('src') ?? '').slice(0, 120)}`), true);
  addEventListener('unhandledrejection', (e) => log(e.reason?.message ?? e.reason));
  document.addEventListener('securitypolicyviolation', (e) => log(`Not allowed here: ${e.blockedURI.slice(0, 160)} (${e.effectiveDirective})`));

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
    else up({ dogeOpen: short(ref), tab: e.button === 1 || e.ctrlKey || e.metaKey || a.target === '_blank' });
  };
  // On the window, so a page's own links and routers get their say first.
  addEventListener('click', link);
  addEventListener('auxclick', link);
  // A search field is a link to a page with what was typed behind it.
  addEventListener('submit', (e) => {
    const form = e.target;
    if (e.defaultPrevented || !/^get$/i.test(form.method)) return;
    e.preventDefault();
    up({ dogeOpen: `${short(form.getAttribute('action') || $.path).split(/[?#]/)[0]}?${new URLSearchParams(new FormData(form, e.submitter))}`, tab: form.target === '_blank' });
  });
  window.open = (ref) => (up({ dogeOpen: short(ref ?? ''), tab: true }), null);
  for (const how of ['pushState', 'replaceState']) {
    const real = history[how];
    history[how] = function (state, title, ref) {
      real.call(history, state, title);
      if (ref) up({ dogePath: short(ref) });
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
/** Files of a site get an address nobody can have, so a page can work with whole addresses and none leads anywhere. */
export const SITE = 'https://site.invalid';
const CSS_REFS = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/g;
const IMPORTS = /(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:\.{0,2}\/)[^"'\n]+)\2/g;

/**
 * One HTML page of a site, with everything it links to inside it, ready for a sandboxed frame. `fileAt` finds files of
 * the site by path and `used` collects them. `load` gives a running page more of them.
 */
export async function packPage(html, at, { fileAt, reader, contentHost, used, parse, saved = {} }) {
  const host = contentHost.replace(/\{id\}.*$/, '');
  const { path } = at;
  const doc = parse(html);
  // A page may say where its paths start.
  const from0 = doc.querySelector('base[href]');
  const base = new URL(from0?.getAttribute('href') ?? '', new URL(path, SITE));
  if (base.origin !== SITE) base.href = new URL(path, SITE).href;
  from0?.remove();
  const target = (ref, from = base) => {
    if (!ref || /^(#|data:|blob:|mailto:|javascript:)/i.test(ref)) return null;
    const inscribed = INSCRIBED.exec(ref);
    if (inscribed) return { id: inscribed[1].toLowerCase() };
    const url = new URL(ref, from);
    if (url.origin !== SITE) return null;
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
  // Files that hold each other over and over would fill the memory.
  let room = 120_000_000;
  const inlined = (type, bytes) => {
    room -= bytes.length;
    if (room < 0) throw new Error('This page is too big to open.');
    return dataUrl(type, bytes);
  };
  const packCss = async (css, from, inside = []) => {
    const links = new Map();
    for (const m of css.matchAll(CSS_REFS)) {
      const ref = (m[2] ?? m[4]).trim();
      const key = target(ref, from)?.id ?? target(ref, from)?.path;
      if (!key || links.has(ref) || inside.includes(key)) continue;
      const f = await load(ref, from).catch(() => null);
      if (f) links.set(ref, inlined(f.type, /css/i.test(f.type) && f.at ? new TextEncoder().encode(await packCss(words(f.bytes), new URL(f.at, base), [...inside, key])) : f.bytes));
    }
    return css.replace(CSS_REFS, (all, q, a, q2, b) => {
      const link = links.get((a ?? b).trim());
      return link ? (a ? `url("${link}")` : `@import "${link}"`) : all;
    });
  };
  // Modules import each other by path. A frame has no paths, so each becomes a link that holds the whole file.
  const packed = new Map();
  const packJs = async (js, from, inside = []) => {
    js = js.replaceAll('import.meta.url', JSON.stringify(from.href));
    for (const ref of new Set([...js.matchAll(IMPORTS)].map((m) => m[3]))) {
      const key = target(ref, from)?.id ?? new URL(ref, from).pathname;
      if (inside.includes(key)) continue;
      if (!packed.has(key)) {
        packed.set(key, load(ref, from).then(async (f) => f && inlined('text/javascript;charset=utf-8', new TextEncoder().encode(
          await packJs(words(f.bytes), f.at ? new URL(f.at, base) : base, [...inside, key])))).catch(() => null));
      }
      const url = await packed.get(key);
      if (url) js = js.replace(IMPORTS, (all, lead, q, r) => (r === ref ? `${lead}${q}${url}${q}` : all));
    }
    return js;
  };

  const jobs = [];
  for (const [select, attr] of [['img,script,audio,video,source,embed,track,input', 'src'], ['link', 'href'], ['video', 'poster'], ['image', 'href'], ['image', 'xlink:href'], ['img:not([src]),source', 'srcset']]) {
    for (const el of doc.querySelectorAll(select)) {
      let ref = el.getAttribute(attr);
      // Of several sizes of one picture, the last is usually the biggest.
      if (attr === 'srcset' && ref && !ref.startsWith('data:')) ref = ref.split(',').at(-1).trim().split(/\s/)[0];
      if (!ref) continue;
      jobs.push(load(ref).then(async (f) => {
        if (!f) return;
        const from = f.at ? new URL(f.at, base) : base;
        if (select === 'link' && /stylesheet/i.test(el.getAttribute('rel') ?? '')) {
          el.setAttribute(attr, inlined('text/css;charset=utf-8', new TextEncoder().encode(await packCss(words(f.bytes), from))));
        } else if (el.tagName === 'SCRIPT' && (el.getAttribute('type') === 'module' || /\bimport\s*\(/.test(words(f.bytes)))) {
          el.setAttribute(attr, inlined('text/javascript;charset=utf-8', new TextEncoder().encode(await packJs(words(f.bytes), from))));
        } else el.setAttribute(attr, inlined(f.type, f.bytes));
        if (attr !== 'srcset') el.removeAttribute('srcset');
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      }).catch(() => undefined));
    }
  }
  for (const el of doc.querySelectorAll('style')) jobs.push(packCss(el.textContent, base).then((css) => (el.textContent = css)).catch(() => undefined));
  for (const el of doc.querySelectorAll('[style*="url("]')) jobs.push(packCss(el.getAttribute('style'), base).then((css) => el.setAttribute('style', css)).catch(() => undefined));
  for (const el of doc.querySelectorAll('script:not([src])')) {
    const type = el.getAttribute('type') ?? '';
    if (type === 'module' || (/^(|text\/javascript)$/.test(type) && /\bimport\s*\(/.test(el.textContent))) jobs.push(packJs(el.textContent, base).then((js) => (el.textContent = js.replace(/<\/script/gi, '<\\/script'))).catch(() => undefined));
    if (type === 'importmap') {
      jobs.push((async () => {
        const map = JSON.parse(el.textContent);
        for (const [k, ref] of Object.entries(map.imports ?? {})) {
          const f = await load(ref);
          if (f) map.imports[k] = inlined('text/javascript;charset=utf-8', new TextEncoder().encode(await packJs(words(f.bytes), f.at ? new URL(f.at, base) : base)));
        }
        el.textContent = JSON.stringify(map).replace(/</g, '\\u003c');
      })().catch(() => undefined));
    }
  }
  await Promise.all(jobs);

  const rules = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: ${host}; style-src 'unsafe-inline' data: blob: ${host}; img-src data: blob: ${host}; media-src data: blob: ${host}; font-src data: blob: ${host}; connect-src data: blob: ${host}; frame-src data: blob: ${host}; worker-src blob: data:; form-action 'none'; base-uri ${SITE}; webrtc 'block'`;
  const about = { name: at.name ?? at.id, path, tail: at.tail ?? '', host, site: SITE, saved };
  const start = `(${insidePage})(${JSON.stringify(about).replace(/</g, '\\u003c')})`;
  // Only now, so what was packed above was looked up by its own address.
  const body = doc.documentElement.outerHTML.replace(/(["'`(=])\/content\/(?=[0-9a-f]{64}i\d)/gi, `$1${host}`);
  const icon = doc.querySelector('link[rel~=icon]')?.getAttribute('href') ?? '';
  return {
    html: `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}"><meta http-equiv="x-dns-prefetch-control" content="off"><base href="${base.href.replaceAll('"', '%22')}"><script>${start}<\/script>${body}`,
    // The same page without us, to keep on a disk.
    save: boxed(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}">${body}`, at.name ?? at.id),
    title: (doc.querySelector('title')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
    icon: icon.startsWith('data:image/') ? icon : '',
    /** A file for the page while it runs. `as` says what it is for, so what it links to comes along. */
    load: async (ref, as) => {
      const f = await load(ref);
      const pack = f && (as === 'css' ? packCss : as === 'js' ? packJs : null);
      if (!pack || (as === 'css' && !/css/i.test(f.type))) return f;
      return { ...f, type: as === 'css' ? 'text/css' : 'text/javascript', bytes: new TextEncoder().encode(await pack(words(f.bytes), f.at ? new URL(f.at, base) : base)) };
    },
  };
}

/** Other names that look exactly like this one (spec §6.1): what the indexes say, and the plain spelling, asked for here. */
async function twinsOf(name, said, reader) {
  const look = lookKey(name);
  const found = new Set(said.flatMap((s) => s.twins ?? []).filter((t) => typeof t === 'string' && lookKey(t) === look));
  if (look !== name && !found.has(look)) {
    const plain = await reader.answers(look).catch(() => []);
    if (plain.some((s) => s.record)) found.add(look);
  }
  found.delete(name);
  return [...found];
}

/** Opens an address: the result of the resolver, with proof. Throws when nothing could be read. */
export async function openAddress(address, reader, choose = 0) {
  const maps = [];
  const content = async (id) => {
    const text = await reader.content(id);
    if (text && parseSiteMap(text)) maps.push(id);
    return text;
  };
  // An inscription by its id. It proves itself, and nobody has to be asked who holds it. A site map opens as its site.
  if (address.id) {
    const alone = { said: [], proofs: [], twins: [], maps, wrong: false };
    const text = await content(address.id);
    if (!maps.length) return { ...alone, kind: 'page', id: address.id };
    const id = await findFile(parseSiteMap(text), address.path, content);
    return { ...alone, kind: id ? 'page' : 'not-found', id: id ?? (await findFile(parseSiteMap(text), '/404', content)), path: address.path, site: address.id };
  }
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
  const shown = await openName(address.name, address.path, { records, content });
  const proofs = [];
  for (const name of new Set([shown.name, shown.from ?? shown.name])) {
    const { record } = known.get(name);
    if (record) proofs.push({ name, lines: await proveName(name, record, reader) });
  }
  const site = known.get(shown.from)?.record?.records.site;
  // What looks like a subname is a subname of something that looks like its parent.
  const above = said[pick].record?.parent;
  const twins = await twinsOf(above ?? address.name, above ? await reader.answers(above) : said, reader);
  return { ...shown, record: said[pick].record, said, proofs, site, twins, maps, wrong: proofs.some((p) => p.lines.some((l) => l.ok === false)) };
}

/** Finds files of the site that is open, by path. `pages` lists the paths its map names. */
export async function siteFiles(site, reader, seen = () => {}) {
  const content = async (id) => {
    const text = await reader.content(id);
    if (text && parseSiteMap(text)) seen(id);
    return text;
  };
  const source = site ? await reader.content(site) : null;
  const map = source === null ? null : parseSiteMap(source);
  return { fileAt: (path) => (map ? findFile(map, path, content) : null), pages: map ? [...map.files.keys()].filter((p) => !p.endsWith('/*')) : [] };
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
export const HOLES = { index: '{name}', handle: '{name}', tx: '{txid}', next: '{txid}', spent: '{vout}', live: '{path}', content: '{id}' };
export const goodSource = (kind, url) => typeof url === 'string' && url.length < 300 && /^https?:\/\/[^\s"'<>;,]+$/.test(url) && url.includes(HOLES[kind]);

/** An add-on is a page on the chain that opens files. `opens` lists the kinds: `model/*`, `audio/midi`, `text/html` for pages. */
export function goodAddon(a) {
  const opens = (Array.isArray(a?.opens) ? a.opens : []).filter((t) => typeof t === 'string' && /^[\w.+-]+\/([\w.+-]+|\*)$/.test(t)).slice(0, 20);
  return INSCRIPTION_ID.test(a?.id ?? '') && opens.length ? { id: a.id, title: String(a.title ?? '').slice(0, 60) || 'Add-on', opens } : null;
}
export const fits = (addon, type) => {
  const kind = type.split(';')[0].trim().toLowerCase();
  return addon.opens.some((t) => t === kind || (t.endsWith('/*') && kind.startsWith(t.slice(0, -1))));
};
/** Where an add-on is told which file to open. It reads it with `fetch`, here and in any viewer. */
export const openWith = (addon, id) => `${addon.id}?open=/content/${id}`;
export const goodSearch = (s) => typeof s === 'string' && s.length < 200 && s.includes('{words}') && parseAddress(s.replace('{words}', 'wow')) !== null;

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
  const offers = (Array.isArray(said?.offers) ? said.offers : []).slice(0, 24).map((o) => ({
    title: text(o?.title, 60),
    about: text(o?.about, 160),
    ...Object.fromEntries(Object.keys(HOLES).filter((k) => goodSource(k, o?.[k]) && o[k].startsWith('https:')).map((k) => [k, o[k]])),
    ...(goodAddon(o) && { addon: goodAddon(o) }),
    ...(goodSearch(o?.search) && { search: o.search }),
  }));
  return {
    offers: offers.filter((o) => o.title && Object.keys(o).length > 2),
    version: Number(said?.version) || 0,
    browser: /^[0-9a-f]{64}i\d+$/.test(said?.browser ?? '') ? said.browser : null,
    places: (Array.isArray(said?.places) ? said.places : [])
      .filter((p) => typeof p?.open === 'string' && parseAddress(p.open))
      .slice(0, 24)
      .map((p) => ({ to: addressText(parseAddress(p.open)), title: text(p.title, 60), about: text(p.about, 80) })),
  };
}
