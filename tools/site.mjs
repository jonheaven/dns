#!/usr/bin/env node
/**
 * Turn a folder into a site on a Dogecoin name. One file, no dependencies, public domain (CC0). Needs Node 20 or newer.
 *
 * It never sees a key and never sends anything: it writes the files, and you inscribe them with any wallet or
 * inscriber you like. The rules are spec §7.1.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFile, parseSiteMap, pathOk } from '../reference/resolve.mjs';

const HELP = `Put a site on a Dogecoin name.

  node tools/site.mjs new <folder>                 start from a small example site
  node tools/site.mjs preview <folder>             look at it on this computer, by the same rules browsers follow
  node tools/site.mjs status <folder>              what still has to be inscribed, and what would break
  node tools/site.mjs add <folder> <file> <id>     say which inscription a file became
  node tools/site.mjs build <folder> <name>        write the record that puts the site on your name
  node tools/site.mjs live <folder> <id>           say that record (or map file) is inscribed
  node tools/site.mjs check <record.json>          is this record right? Says what is wrong in plain words
  node tools/site.mjs verify <folder> <address>    compare your files with what is on chain, through any content host
                                                   (for example https://doginals.lol/content/)
`;
const STATE = '.dns-site.json';
const ID = /^[0-9a-f]{64}i\d+$/;
/** What fits in the one transaction a record has to fit in (spec §5.0). */
const RECORD_BYTES = 1270;
const TYPES = {
  html: 'text/html;charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon', txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8', mp3: 'audio/mpeg',
  ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', wasm: 'application/wasm', glb: 'model/gltf-binary',
};
const typeOf = (path) => TYPES[path.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const kb = (n) => (n < 1000 ? `${n} bytes` : `${(n / 1000).toFixed(1)} KB`);

class Stop extends Error {}

/** Every file of the site as { path, file, bytes, sha }. Files and folders that start with a dot stay at home. */
export function filesOf(folder) {
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Stop(`There is no folder “${folder}”.`);
  const out = [];
  const walk = (dir, at) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) walk(join(dir, e.name), `${at}${e.name}/`);
      else if (e.isFile()) {
        const file = join(dir, e.name);
        const bytes = readFileSync(file);
        const path = `${at}${e.name}` === '/index.html' ? '/' : `${at}${e.name}`;
        out.push({ path, file, bytes, sha: sha256(bytes) });
      }
    }
  };
  walk(folder, '/');
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function readState(folder) {
  const path = join(folder, STATE);
  return { files: {}, base: null, built: null, ...(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}) };
}
const writeState = (folder, state) => writeFileSync(join(folder, STATE), `${JSON.stringify(state, null, 2)}\n`);

const PRIVATE_NAME = /(^|\/)(id_(rsa|dsa|ecdsa|ed25519)|wallet\.dat|credentials(\.json)?|secrets?\.(json|ya?ml|toml|txt|env)|[^/]*\.(pem|p12|pfx|kdbx?|keystore|ppk|env|key))$/i;
const PRIVATE_TEXT = [
  [/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY( BLOCK)?-----/, 'a private key'],
  [/\b(?:xprv|yprv|zprv|dgpv)[1-9A-HJ-NP-Za-km-z]{100,112}\b/, 'a wallet’s master key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an Amazon key'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/, 'a GitHub key'],
  [/\bsk-(?:(?:ant|proj)-[A-Za-z0-9_-]{32,}|[A-Za-z0-9]{40,})\b/, 'an AI service key'],
  [/\b[sr]k_live_[A-Za-z0-9]{16,}\b/, 'a payment service key'],
  [/\bxox[abprs]-[A-Za-z0-9-]{20,}\b/, 'a Slack key'],
];
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** A private key as wallets write it down. Its last four bytes are a checksum, so a word that only looks like one is not. */
function isWalletKey(word) {
  let n = 0n;
  for (const c of word) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  const bytes = Buffer.from(n.toString(16).padStart(word.length > 51 ? 76 : 74, '0'), 'hex');
  const twice = createHash('sha256').update(createHash('sha256').update(bytes.subarray(0, -4)).digest()).digest();
  return twice.subarray(0, 4).equals(bytes.subarray(-4));
}

/** Why this file must never go on a chain everybody can read, or null. It can’t know every secret there is. */
export function privateReason({ path, bytes }) {
  if (PRIVATE_NAME.test(path.slice(1))) return 'files with this name usually hold keys or passwords';
  if (bytes.subarray(0, 8000).includes(0)) return null;
  const text = bytes.toString('utf8');
  for (const [pattern, what] of PRIVATE_TEXT) if (pattern.test(text)) return `it has ${what} in it`;
  const words = text.match(/(?<![1-9A-HJ-NP-Za-km-z])[Q6KL5][1-9A-HJ-NP-Za-km-z]{50,51}(?![1-9A-HJ-NP-Za-km-z])/g) ?? [];
  return words.some(isWalletKey) ? 'it has a wallet’s private key in it' : null;
}
const secretsIn = (files) => files.flatMap((f) => (privateReason(f) ? `${nameOf(f.path)}: ${privateReason(f)}.` : []));

/** Things that work on an ordinary web host and not on a name. */
export function warningsFor(files) {
  const out = [];
  if (!files.some((f) => f.path === '/')) out.push('There is no index.html, so the site has no front page.');
  for (const f of files) {
    if (!pathOk(f.path)) out.push(`${f.path}: rename it. Paths can’t have spaces, ?, # or \\ in them.`);
    if (!/\.(html|css)$/.test(f.path) && f.path !== '/') continue;
    const text = f.bytes.toString('utf8');
    const refs = [...text.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)/gi)];
    for (const [, ref] of text.matchAll(/<link\b[^>]*\bhref\s*=\s*["']((?:https?:)?\/\/[^"']+)/gi)) {
      out.push(`${f.path}: “${ref}” comes from another website. Browsers block that. Put the file in this folder.`);
    }
    for (const [whole, a, b] of refs) {
      const ref = a ?? b;
      if (/^\/(?!\/|content\/)/.test(ref)) out.push(`${f.path}: “${ref}” starts with a slash, so it can leave your site. Write it without one.`);
      else if (/^(https?:)?\/\//i.test(ref) && (!/^href/i.test(whole))) {
        out.push(`${f.path}: “${ref}” comes from another website. Browsers block that. Put the file in this folder.`);
      }
    }
  }
  return out;
}

const mapOf = (files, state) => Object.fromEntries(files.map((f) => [f.path, state.files[f.path].id]));

/**
 * What to inscribe to put these files on the name: { record, mapFile }.
 *
 * After a first full map is on chain, only what changed is written, with "/*" pointing at that map. It always points at
 * the full one, never at the last small one, so a reader opens two maps however often you edit.
 */
export function plan(name, map, base) {
  const record = (rest) => ({ p: 'dns', op: 'config', name, ...rest });
  const size = (v) => Buffer.byteLength(JSON.stringify(v));
  const full = record({ map });
  if (base) {
    const gone = Object.keys(base.map).filter((path) => !(path in map));
    const changed = Object.fromEntries(Object.entries(map).filter(([path, id]) => base.map[path] !== id));
    if (!gone.length) {
      if (!Object.keys(changed).length) return { record: record({ site: base.id }), full: false };
      const small = record({ map: { ...changed, '/*': base.id } });
      if (size(small) < size(full) && size(small) <= RECORD_BYTES) return { record: small, full: false };
    }
  }
  if (size(full) <= RECORD_BYTES) return { record: full, full: true };
  return { mapFile: { map }, full: true };
}

/** Everything wrong with a record, in plain words. Empty when it is right. */
export function check(text) {
  const bytes = Buffer.byteLength(text);
  const out = [];
  let body;
  try {
    body = JSON.parse(text);
  } catch (e) {
    return [`This is not JSON: ${e.message}`];
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['A record is one JSON object, in { }.'];
  const inner = body.config && typeof body.config === 'object' ? { ...body.config, ...body } : body;
  if (String(body.p).toLowerCase() !== 'dns') {
    out.push(`“p” says which protocol this is, so it has to be "dns". Here it is ${JSON.stringify(body.p) ?? 'missing'}, and no name index will read it.`);
  }
  if (!/^(config|reg|register|primary)$/i.test(String(body.op))) {
    out.push(`“op” says what to do. To set a site it is "config". Here it is ${JSON.stringify(body.op) ?? 'missing'}.`);
  }
  if (typeof body.name !== 'string' || !body.name.includes('.')) out.push('“name” has to be the whole name, like "jon.doge".');
  if (inner.map !== undefined && !parseSiteMap(JSON.stringify(inner))) {
    out.push('One entry in “map” is wrong, and one wrong entry switches off the whole map.');
    for (const [path, id] of Object.entries(inner.map ?? {})) {
      if (!pathOk(path)) out.push(`  ${JSON.stringify(path)}: a path starts with / and has no spaces, ? or #.`);
      if (typeof id !== 'string' || !ID.test(id.trim().toLowerCase())) out.push(`  ${path}: ${JSON.stringify(id)} is not an inscription id. An id is 64 letters and digits, then i0.`);
    }
  }
  if (inner.site !== undefined && !ID.test(String(inner.site).trim().toLowerCase())) out.push('“site” has to be an inscription id: 64 letters and digits, then i0.');
  if (bytes > RECORD_BYTES) out.push(`It is ${bytes} bytes. A record has to fit in one transaction, about ${RECORD_BYTES} bytes. Inscribe the map as its own file and point “site” at it.`);
  return out;
}

/** A folder on this computer, answered by the same lookup a browser uses. Nothing leaves the machine. */
export function preview(folder, port = 4269) {
  const root = '/your-name.doge';
  const server = createServer(async (req, res) => {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      path = '/';
    }
    if (path === '/' || path === root) return res.writeHead(302, { location: `${root}/` }).end();
    // As on a name: a page can’t use the browser’s storage, and only files of the site load.
    const rules = "sandbox allow-scripts allow-popups; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:";
    const send = (code, type, body) => res.writeHead(code, { 'content-type': type, 'content-security-policy': rules, 'cache-control': 'no-store', 'access-control-allow-origin': '*' }).end(body);
    if (!path.startsWith(`${root}/`)) return send(404, 'text/plain;charset=utf-8', `${path} is outside your site. A link that starts with a slash does this.`);
    const files = filesOf(folder);
    const map = { files: new Map(files.map((f) => [f.path, f.path])), entry: null };
    const none = async () => null;
    const found = await findFile(map, path.slice(root.length), none);
    const at = found ?? (await findFile(map, '/404', none));
    const file = files.find((f) => f.path === at);
    if (!file) return send(404, 'text/plain;charset=utf-8', 'This site has no such page.');
    return send(found ? 200 : 404, at === '/' ? TYPES.html : typeOf(at), file.bytes);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}${root}/` }));
  });
}

const pathIn = (name) => {
  const path = `/${name.replaceAll('\\', '/').replace(/^(\.?\/)+/, '')}`;
  return path === '/index.html' ? '/' : path;
};
const nameOf = (path) => (path === '/' ? 'index.html' : path.slice(1));
const idFrom = (text) => {
  const id = String(text ?? '').trim().toLowerCase();
  if (!ID.test(id)) throw new Stop('That is not an inscription id. An id is 64 letters and digits, then i0.');
  return id;
};
const waiting = (files, state) => files.filter((f) => state.files[f.path]?.sha !== f.sha);

const commands = {
  new([folder], say) {
    if (!folder) throw new Stop('Which folder? For example: node tools/site.mjs new my-site');
    if (existsSync(folder) && readdirSync(folder).length) throw new Stop(`“${folder}” already has files in it. Nothing was changed.`);
    cpSync(fileURLToPath(new URL('./starter', import.meta.url)), folder, { recursive: true });
    say(`Made ${folder}. Change the files, then look at them:\n  node tools/site.mjs preview ${folder}`);
  },
  async preview([folder, port], say) {
    filesOf(folder ?? '');
    const { url } = await preview(folder, port ? Number(port) : undefined);
    say(`${url}\nChange a file and reload. Ctrl+C stops it.`);
  },
  status([folder], say) {
    const files = filesOf(folder ?? '');
    const state = readState(folder);
    const todo = waiting(files, state);
    for (const f of files) say(`${todo.includes(f) ? (state.files[f.path] ? 'changed ' : 'to do   ') : 'on chain'}  ${nameOf(f.path)}  ${kb(f.bytes.length)}  ${typeOf(nameOf(f.path))}`);
    for (const w of warningsFor(files)) say(`! ${w}`);
    const secrets = secretsIn(files);
    if (secrets.length) throw new Stop(`\nDo not inscribe these. Everything on the chain is public for good. Move them out of the folder:\n${secrets.join('\n')}`);
    say(todo.length
      ? `\n${todo.length} to inscribe, ${kb(todo.reduce((n, f) => n + f.bytes.length, 0))}. After each one: node tools/site.mjs add ${folder} <file> <id>`
      : `\nEvery file is on chain. Next: node tools/site.mjs build ${folder} <your name>`);
  },
  add([folder, name, id], say) {
    const files = filesOf(folder ?? '');
    const file = files.find((f) => f.path === pathIn(name ?? ''));
    if (!file) throw new Stop(`There is no “${name}” in ${folder}.`);
    const state = readState(folder);
    state.files[file.path] = { id: idFrom(id), sha: file.sha };
    writeState(folder, state);
    say(`Noted. ${waiting(files, state).length} left to inscribe.`);
  },
  build([folder, typed], say) {
    const name = String(typed ?? '').trim().toLowerCase();
    if (!name.includes('.')) throw new Stop('Which name? For example: node tools/site.mjs build my-site jon.doge');
    const files = filesOf(folder);
    const state = readState(folder);
    const todo = waiting(files, state);
    if (todo.length) throw new Stop(`These are not inscribed yet: ${todo.map((f) => nameOf(f.path)).join(', ')}. See: node tools/site.mjs status ${folder}`);
    const map = mapOf(files, state);
    if (!parseSiteMap(JSON.stringify({ map }))) throw new Stop(warningsFor(files).join('\n') || 'This folder can’t be a site map.');
    const { record, mapFile, full } = plan(name, map, state.base);
    const out = `${resolve(folder)}${mapFile ? '-map' : '-record'}.json`;
    const text = JSON.stringify(record ?? mapFile);
    writeFileSync(out, text);
    state.built = full ? map : null;
    writeState(folder, state);
    say(`Wrote ${out} (${kb(Buffer.byteLength(text))}).`);
    if (mapFile) say(`This site is too big for one record, so its map is a file of its own.\n1. Inscribe that file as application/json, from any address.\n2. node tools/site.mjs live ${folder} <its id>\n3. Run build again. It then writes the small record for ${name}.`);
    else say(`Inscribe it as application/json from the address that holds ${name}. That address’s signature is what makes it count.${full ? `\nThen: node tools/site.mjs live ${folder} <its id>, so your next edit only has to list what changed.` : ''}`);
  },
  live([folder, id], say) {
    filesOf(folder ?? '');
    const state = readState(folder);
    if (!state.built) throw new Stop('There is nothing new to note. A small edit needs no “live”: the next one builds on the same full map.');
    state.base = { id: idFrom(id), map: state.built };
    state.built = null;
    writeState(folder, state);
    say('Noted. From now on “build” only lists the pages that changed.');
  },
  check([file], say) {
    if (!file || !existsSync(file)) throw new Stop('Which file? For example: node tools/site.mjs check record.json');
    const wrong = check(readFileSync(file, 'utf8'));
    if (wrong.length) throw new Stop(wrong.join('\n'));
    say('This record is right. It counts when the address that holds the name inscribes it.');
  },
  async verify([folder, host], say) {
    if (!/^https?:\/\//.test(host ?? '')) throw new Stop('Which content host? For example https://doginals.lol/content/');
    const state = readState(folder ?? '');
    const files = filesOf(folder);
    let bad = 0;
    for (const f of files) {
      const id = state.files[f.path]?.id;
      if (!id) {
        say(`–  ${nameOf(f.path)}: not inscribed yet`);
        continue;
      }
      const res = await fetch(`${host.replace(/\/?$/, '/')}${id}`).catch(() => null);
      const same = res?.ok && sha256(Buffer.from(await res.arrayBuffer())) === f.sha;
      if (!same) bad++;
      say(`${same ? '✓' : '✕'}  ${nameOf(f.path)}${same ? '' : res?.ok ? ': the chain has a different file' : ': the host has no such file yet'}`);
    }
    if (bad) throw new Stop(`${bad} of ${files.length} do not match.`);
  },
};

/** Runs one command. Returns the exit code. */
export async function run([command, ...args], say = console.log) {
  if (!Object.hasOwn(commands, command ?? '')) {
    say(HELP);
    return command ? 1 : 0;
  }
  try {
    await commands[command](args, say);
    return 0;
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    say(e.message);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await run(process.argv.slice(2));
