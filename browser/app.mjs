// The Doge browser: one page that opens Dogecoin names and checks what it shows. `build.mjs` packs it into one file.
import { openName, parseSiteMap, findFile } from '../reference/resolve.mjs';
import { checkRecordWriter, claimsName, dnsBody, lookKey, lowerName, paysAddress, readInscription, readTx, recordText } from '../reference/verify.mjs';

/** Where to ask. Anyone can change these in the page, and add more. Nothing they answer is taken on trust. */
export const DEFAULTS = {
  // Who holds a name and which records it has. Indexes run by different people are what make a lie easy to spot.
  index: ['https://doginals.lol/api/indexer/api/dns/name/{name}'],
  // Raw transactions. Any explorer will do, because the id proves the bytes.
  tx: ['https://doginals.lol/api/indexer/api/tx/{txid}/raw', 'https://api.blockcypher.com/v1/doge/main/txs/{txid}?includeHex=true&limit=1'],
  // Which transactions a big file runs over: the whole list, or which one spent another one's first output.
  next: ['https://doginals.lol/api/indexer/api/tx/{txid}/parts', 'https://api.blockcypher.com/v1/doge/main/txs/{txid}?limit=1'],
  // Files too big for one transaction.
  content: ['https://doginals.lol/content/{id}'],
};
const INSCRIPTION_ID = /^[0-9a-f]{64}i\d+$/;
const WAIT = 20_000;
/** Explorers that are free to use allow about a hundred questions an hour, so the longest files are not followed. */
const MOST_PARTS = 60;
const words = (bytes) => new TextDecoder().decode(bytes);
const hostOf = (url) => url.split('/')[2] ?? url;

/** Everything that talks to the outside. `get` is `fetch`, passed in so tests can answer for it. */
export function makeReader(sources, get) {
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
    for (const url of sources.tx) {
      try {
        const res = await ask(url.replace('{txid}', txid));
        if (!res.ok) continue;
        const body = await res.text();
        const found = readTx(body.trim().startsWith('{') ? JSON.parse(body).hex : body.trim());
        if (found.id === txid) return found;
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
  /** Follows a big file through all its transactions. True when every byte we were given is the chain's. */
  const proveWhole = (id) => once(`whole ${id}`, async () => {
    const f = await file(id);
    const parts = [await tx(id.slice(0, 64))];
    for (;;) {
      const read = readInscription(parts);
      if (!read.left) {
        const ok = read.body.length === f.bytes.length && read.body.every((b, i) => b === f.bytes[i]);
        f.checked = ok ? 'all' : 'wrong';
        return ok;
      }
      const next = parts.length < MOST_PARTS && (await after(parts.at(-1).id, parts[0].id));
      if (!next) throw new Error('The rest of the file could not be followed.');
      parts.push(await tx(next));
      if (readInscription(parts).left === read.left) throw new Error('The rest of the file could not be followed.');
    }
  });

  const isText = (type) => /json|text\/plain/i.test(type);
  /** What the resolver asks for: the text of an inscription that may be a site map. */
  const content = async (id) => {
    const f = await file(id);
    return isText(f.type) && f.bytes.length < 800_000 ? words(f.bytes) : null;
  };

  /** What every index says about a name: [{ from, record }], record null when it says nobody holds it. */
  const answers = (name) => once(`name ${name}`, async () => {
    const all = await Promise.all(sources.index.map(async (url) => {
      try {
        const res = await ask(url.replace('{name}', encodeURIComponent(name)));
        if (res.status === 404) return { from: hostOf(url), record: null };
        if (!res.ok) return null;
        const body = await res.json();
        const r = 'record' in body ? body.record : body;
        if (!r) return { from: hostOf(url), record: null };
        return {
          from: hostOf(url),
          record: { name: r.name, claim: r.inscription_id, owner: r.owner, satpoint: r.satpoint, config: r.config_inscription_id ?? null, records: r.records ?? {} },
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

  return { tx, file, proveWhole, content, answers };
}

/** Two indexes agree when they name the same claim, holder, record and site. */
export function disagreement(said) {
  const key = ({ record: r }) => (r ? [r.claim, r.owner, r.config, r.records.site ?? '', r.records.url ?? ''].join(' ') : 'nobody');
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
    const ok = claimsName(words(file.bytes), name);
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
    const body = dnsBody(words(readInscription(reveal)?.body ?? new Uint8Array()));
    if (!signed.signed || !body || lowerName(body.name) !== name) {
      return [...lines, { ok: false, text: 'The holder’s key did not sign this record.' }];
    }
    const site = recordText(body, 'site', 'relay', 'insc', 'html');
    const own = site === undefined && parseSiteMap(JSON.stringify(body)) ? config : undefined;
    const setsIt = records.url ? recordText(body, 'url', 'website') !== undefined : (site ?? own)?.trim().toLowerCase() === records.site;
    if (!setsIt) lines.push({ ok: null, text: 'The holder signed the newest record, but an older one set the site.' });
    else if (signed.bound) lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site, every byte of it.' });
    else lines.push({ ok: true, text: 'The holder’s key signed the record that sets this site. It uses the older lock, so its wording rests on that transaction being in a block.' });
  } catch (e) {
    lines.push({ ok: null, text: `The record could not be checked. ${e.message}` });
  }
  return lines;
}

/** `jon.doge/about` → { name, path }. A name in plain words, so people can type what they see. */
export function parseAddress(typed) {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]+)([^?#]*)/i.exec(typed.trim());
  if (!m || !m[1].includes('.')) return null;
  let path = m[2] || '/';
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not encoded.
  }
  return { name: lowerName(m[1]), path };
}

const TYPES = { css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml' };
const INSCRIBED = /^(?:https?:\/\/[^/]+)?\/content\/([0-9a-f]{64}i\d+)\/?$/i;

/**
 * One HTML page of a site, with everything it links to inside it, ready for a sandboxed frame. `site` finds files by
 * path; `used` collects them. What a page's own script loads while running goes to the content host, unchecked.
 */
export async function packPage(html, path, { fileAt, reader, contentHost, used, parse }) {
  const host = contentHost.replace(/\{id\}.*$/, '');
  const doc = parse(html.replace(/(["'`(=])\/content\/(?=[0-9a-f]{64}i\d)/gi, `$1${host}`));
  const base = new URL(path, 'http://site');
  const target = (ref, from = base) => {
    if (!ref || /^(#|data:|blob:|mailto:|javascript:)/i.test(ref)) return null;
    const inscribed = INSCRIBED.exec(ref);
    if (inscribed) return { id: inscribed[1].toLowerCase() };
    const url = new URL(ref, from);
    if (url.host !== 'site') return null;
    let at = url.pathname;
    try {
      at = decodeURIComponent(at);
    } catch {
      // Not encoded.
    }
    return { path: at, hash: url.hash };
  };
  const load = async (ref, from) => {
    const t = target(ref, from);
    const id = t && (t.id ?? (await fileAt(t.path)));
    if (!id) return null;
    const f = await reader.file(id);
    used.set(id, f);
    return { ...f, at: t.path, type: f.type || TYPES[(t.path ?? '').split('.').pop()] || 'application/octet-stream' };
  };
  const dataUrl = (type, bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return `data:${type.replace(/\s/g, '')};base64,${btoa(s)}`;
  };
  const packCss = async (css, from) => {
    const refs = [...new Set([...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]))];
    for (const ref of refs) {
      const f = await load(ref, from).catch(() => null);
      if (f) css = css.replaceAll(ref, dataUrl(f.type, f.bytes));
    }
    return css;
  };

  const jobs = [];
  for (const [select, attr] of [['img,script,audio,video,source,embed,track,input', 'src'], ['link', 'href'], ['video', 'poster'], ['image', 'href']]) {
    for (const el of doc.querySelectorAll(select)) {
      const ref = el.getAttribute(attr);
      if (!ref) continue;
      jobs.push(load(ref).then(async (f) => {
        if (!f) return;
        if (select === 'link' && /stylesheet/i.test(el.getAttribute('rel') ?? '')) {
          const css = await packCss(words(f.bytes), f.at ? new URL(f.at, base) : base);
          el.setAttribute(attr, dataUrl('text/css;charset=utf-8', new TextEncoder().encode(css)));
        } else el.setAttribute(attr, dataUrl(f.type, f.bytes));
        el.removeAttribute('srcset');
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      }).catch(() => undefined));
    }
  }
  for (const el of doc.querySelectorAll('style')) jobs.push(packCss(el.textContent, base).then((css) => (el.textContent = css)));
  await Promise.all(jobs);

  for (const a of doc.querySelectorAll('a[href]')) {
    const t = target(a.getAttribute('href'));
    if (t?.path) a.setAttribute('data-doge-open', t.path);
    else if (/^https?:/i.test(a.getAttribute('href'))) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  }
  const rules = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: ${host}; style-src 'unsafe-inline' data: ${host}; img-src data: blob: ${host}; media-src data: blob: ${host}; font-src data: ${host}; connect-src data: blob: ${host}; frame-src data: ${host}; worker-src blob: data:; form-action 'none'; base-uri 'none'`;
  const links = `addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('[data-doge-open]');if(a){e.preventDefault();parent.postMessage({dogeOpen:a.getAttribute('data-doge-open')},'*')}})`;
  const usesHost = doc.documentElement.outerHTML.includes(host);
  return {
    html: `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}"><script>${links}<\/script>${doc.documentElement.outerHTML}`,
    usesHost,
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
  return { ...shown, said, proofs, site, twins, wrong: proofs.some((p) => p.lines.some((l) => l.ok === false)) };
}

/** Finds files of the site that is open, by path. */
export async function siteFiles(site, reader) {
  const source = await reader.content(site);
  const map = source === null ? null : parseSiteMap(source);
  return (path) => (map ? findFile(map, path, reader.content) : null);
}
