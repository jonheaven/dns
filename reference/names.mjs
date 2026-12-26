/**
 * Read a Dogecoin name, and a dns body, exactly the way the spec says (§5.1, §5.2, §5.3, §6, §7).
 *
 * One file, public domain (CC0). It was written from the text of the spec and not from any indexer, so that the two can be
 * checked against each other. `vectors/conformance.json` runs against it.
 *
 *   readName(text)   the stored form of a name, or null when it is not one
 *   readSubname(text)  { name, parent } of `pay.jon.doge`, or null (§5.9)
 *   readReveal(tx)   { type, body } of the inscription in a transaction from `readTx`, or null (§5.0)
 *   readBody(bytes)  { op: 'register' | 'config' | 'primary', name, records } or null; a config of a subname has `parent` too
 *   overlay(a, b)    the records of a name after a config
 *
 * The letters, numbers and emoji come from the engine that runs this file. The spec fixes Unicode 18.0: an older engine does
 * not know the characters that were added since, and refuses a name that uses one.
 */
import { isDogecoinAddress, looseCommas, readInscription, recordText } from './verify.mjs';

// ---------- names (§6) ----------

/** Not Script=Common or Inherited: every script a letter can belong to (Unicode 18.0). Unknown ones are skipped below. */
const SCRIPTS = `Adlm Aghb Ahom Arab Armi Armn Avst Bali Bamu Bass Batk Beng Bhks Bopo Brah Brai Bugi Buhd Cakm Cans Cari
Cham Cher Chrs Copt Cpmn Cprt Cyrl Deva Diak Dogr Dsrt Dupl Egyp Elba Elym Ethi Gara Geor Glag Gong Gonm Goth Gran Grek Gujr
Gukh Guru Hang Hani Hano Hatr Hebr Hira Hluw Hmng Hmnp Hung Ital Java Kali Kana Kawi Khar Khmr Khoj Kits Knda Krai Kthi Lana
Laoo Latn Lepc Limb Lina Linb Lisu Lyci Lydi Mahj Maka Mand Mani Marc Medf Mend Merc Mero Mlym Modi Mong Mroo Mtei Mult Mymr
Nagm Nand Narb Nbat Newa Nkoo Nshu Ogam Olck Onao Orkh Orya Osge Osma Ougr Palm Pauc Perm Phag Phli Phlp Phnx Plrd Prti Rjng
Rohg Runr Samr Sarb Saur Sgnw Shaw Shrd Sidd Sidt Sind Sinh Sogd Sogo Sora Soyo Sund Sunu Sylo Syrc Tagb Takr Tale Talu Taml
Tang Tavt Tayo Telu Tfng Tglg Thaa Thai Tibt Tirh Tnsa Todr Tols Toto Tutg Ugar Vaii Vith Wara Wcho Xpeo Xsux Yezi Yiii Zanb`
  .split(/\s+/)
  .flatMap((code) => {
    try {
      return [{ code, has: new RegExp(`\\p{scx=${code}}`, 'u') }];
    } catch {
      return [];
    }
  });
const TOGETHER = [['Latn', 'Hani', 'Hira', 'Kana'], ['Latn', 'Hani', 'Bopo'], ['Latn', 'Hani', 'Hang']];
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/u;
const NOTHING_TO_SEE = /[\p{Default_Ignorable_Code_Point}\p{White_Space}]/u;
/** Letters, digits and marks that read as `.` or `/` (data/dot-slash-lookalikes.txt). The rest of that file fails anyway. */
const DOT_OR_SLASH = new Set([
  0x00b7, 0x0387, 0x0589, 0x0660, 0x06d4, 0x06f0, 0x0701, 0x0702, 0x1427, 0x1735, 0x2024, 0x2027, 0x2044, 0x2215, 0x2571, 0x27cb,
  0x29f6, 0x29f8, 0x2e31, 0x2e33, 0x3002, 0x3033, 0x30fb, 0xa4f8, 0xa60e, 0xa78f, 0xff0f, 0xff61, 0xff65, 0x10a50, 0x1d16d,
]);

/** Fullwidth `ＡＢＣ` to `ABC`. */
const fold = (text) => text.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** One side of the dot. */
function isPart(part) {
  const chars = [...part];
  if (chars.length < 1 || chars.length > 63 || part.startsWith('-') || part.endsWith('-')) return false;
  const letters = [];
  for (const [i, c] of chars.entries()) {
    const before = chars[i - 1] ?? '';
    const after = chars[i + 1] ?? '';
    if (c <= '\x7f') {
      if (!/[a-z0-9-]/.test(c)) return false;
      if (/[a-z]/.test(c)) letters.push(c);
    } else if (DOT_OR_SLASH.has(c.codePointAt(0)) || /[‘’ʼ]/.test(c)) return false;
    else if (c === '\u200D') {
      if (!(EMOJI.test(before) || before === '\uFE0F') || !EMOJI.test(after)) return false;
    } else if (c === '\uFE0E' || c === '\uFE0F') {
      if (!EMOJI.test(before) && !(/[0-9]/.test(before) && after === '\u20E3')) return false;
    } else if (NOTHING_TO_SEE.test(c)) return false;
    else if (EMOJI.test(c)) continue;
    else if (/[\p{L}\p{N}]/u.test(c)) letters.push(c);
    else if (!/\p{M}/u.test(c)) return false;
  }
  // One script, or one of the three East Asian sets. A letter of no particular script fits all of them.
  const scripts = letters.map((c) => SCRIPTS.filter((s) => s.has.test(c)).map((s) => s.code)).filter((s) => s.length);
  return !scripts.length || SCRIPTS.some(({ code }) => scripts.every((s) => s.includes(code))) ||
    TOGETHER.some((set) => scripts.every((s) => s.some((code) => set.includes(code))));
}

/** The stored form of a name, or null. It does not trim. */
export function readName(raw) {
  if (typeof raw !== 'string' || raw.includes('\uFF0E')) return null;
  const text = fold(raw).replace(/[A-Z]/g, (c) => c.toLowerCase());
  const parts = text.split('.');
  if (parts.length !== 2 || !parts.every(isPart)) return null;
  return parts[1] === 'bitmap' || parts[1].startsWith('dogemap') ? null : text;
}

/** A subname: one more part in front of a name (§5.9). It does not trim either. */
export function readSubname(raw) {
  if (typeof raw !== 'string') return null;
  const dot = raw.indexOf('.');
  const parent = readName(raw.slice(dot + 1));
  // The first part follows the same rules as any label, so it is read as one.
  const label = parent && readName(`${raw.slice(0, dot)}.doge`)?.slice(0, -5);
  return label ? { name: `${label}.${parent}`, parent } : null;
}

// ---------- the inscription (§5.0) ----------

/** The one inscription of a transaction that can be a name: whole, in input 0, made of short pushes only. */
export function readReveal(tx) {
  const { script, txid } = tx.inputs[0] ?? {};
  if (!script || /^0+$/.test(txid)) return null;
  for (let i = 0; i < script.length; ) {
    const op = script[i++];
    // OP_0 to 75 bytes, OP_PUSHDATA1, OP_1 to OP_16. The original Doginals reader gets the length of longer pushes wrong.
    if (op <= 75) i += op;
    else if (op === 76) i += 1 + script[i];
    else if (op < 81 || op > 96) return null;
  }
  const file = readInscription(tx);
  return file && !file.left ? file : null;
}

// ---------- bodies (§5.1, §5.2) ----------

const trim = (s) => s.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
const size = (s) => [...s].length;

const MAX_DEPTH = 127;
const deep = (v, left = MAX_DEPTH) => v !== null && typeof v === 'object' && (!left || Object.values(v).some((x) => deep(x, left - 1)));

/** The object a JSON body holds, or null. */
function readObject(text) {
  for (const json of [text, looseCommas(text)]) {
    try {
      const v = JSON.parse(json, (key, x) => {
        if (/\p{Cs}/u.test(key) || (typeof x === 'string' && /\p{Cs}/u.test(x)) || x === Infinity || x === -Infinity) throw new Error('not JSON');
        return x;
      });
      return deep(v) ? null : v;
    } catch {
      // Not JSON as written.
    }
  }
  return null;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isWord = (v, ...words) => typeof v === 'string' && words.includes(v.toLowerCase());

/**
 * `body` is the bytes of the inscription and `type` its content type. The answer is what an index
 * goes on with: it still has to ask who signed the records (§5.8). `null` is not a dns body.
 */
export function readBody(body, type = 'text/plain') {
  if (!/^(text\/plain|application\/json)$/i.test(trim(type.split(';')[0]))) return null;
  let text;
  try {
    text = trim(typeof body === 'string' ? body : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body));
  } catch {
    return null;
  }
  if (!text.startsWith('{')) {
    const name = readName(text.split(/\p{White_Space}/u)[0]);
    return name && { op: 'register', name, records: {} };
  }
  const json = readObject(text);
  if (!isObject(json) || !isWord(json.p, 'dns') || ('op' in json && typeof json.op !== 'string')) return null;
  if (isWord(json.op, 'primary') && json.name === '') return { op: 'primary', name: '', records: {} };
  const sub = readSubname(json.name);
  const name = sub?.name ?? readName(json.name);
  if (!name || (sub && isWord(json.op, 'primary', 'reg', 'register'))) return null;
  if (isWord(json.op, 'primary')) return { op: 'primary', name, records: {} };
  const records = readRecords(isObject(json.config) ? { ...json.config, ...json } : json, name);
  if (isWord(json.op, 'reg', 'register')) {
    const work = Object.fromEntries(['bitworkc', 'bitworkr'].filter((k) => typeof json[k] === 'string').map((k) => [k, json[k]]));
    return { op: 'register', name, records, ...(Object.keys(work).length && { work }) };
  }
  if (isWord(json.op, 'config', 'update', 'upd') || (json.op === undefined && Object.keys(records).length)) return { op: 'config', name, ...(sub && { parent: sub.parent }), records };
  return null;
}

// ---------- records (§7) ----------

const inscription = (s) => (/^[0-9a-f]{64}i(0|[1-9][0-9]{0,9})$/i.test(s) ? s.toLowerCase() : null);
const link = (s, most, scheme = /^https?:\/\/[^/]/i) =>
  size(s) <= most && scheme.test(s) && !/[\p{White_Space}\p{Cc}]/u.test(s) ? s : null;
const picture = (s) => inscription(s) ?? link(s, 128, /^https:\/\/[^/]/i);

/** A bech32 string of this kind with a correct checksum (BIP-173, no limit of 90). Lowercase, or null. */
export function bech32(text, kind) {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return null;
  const s = text.toLowerCase();
  const data = [...s.slice(kind.length + 1)].map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
  if (!s.startsWith(`${kind}1`) || data.length < 6 || data.includes(-1)) return null;
  const codes = [...kind].map((c) => c.charCodeAt(0));
  let sum = 1;
  for (const v of [...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31), ...data]) {
    const top = sum >>> 25;
    sum = ((sum & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => (sum ^= (top >> i) & 1 ? g : 0));
  }
  return sum === 1 ? s : null;
}

/** `user@host`, lowercase: a user of 1 to 64, and a host of two parts or more, 128 at most in all. */
const lightningAddress = (s) => {
  const [user, host, more] = s.toLowerCase().split('@');
  const ok = more === undefined && /^[a-z0-9._+-]{1,64}$/.test(user) && host?.length <= 128 &&
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host);
  return ok ? s.toLowerCase() : null;
};

const TEXT = {
  address: [['address', 'rev'], (s) => (isDogecoinAddress(s) ? s : null)],
  url: [['url', 'website'], (s) => link(s, 512)],
  site: [['site', 'relay', 'insc', 'html'], inscription],
  avatar: [['avatar'], picture],
  banner: [['banner'], picture],
  content: [['content'], (s) => (size(s) <= 280 ? s : null)],
  cname: [['cname'], (s, self) => (readName(s) !== self ? readName(s) : null)],
  nostr: [['nostr'], (s) => (/^[0-9a-f]{64}$/i.test(s) ? s.toLowerCase() : s.length === 63 ? bech32(s, 'npub') : null)],
  lightning: [['lightning', 'lud16'], (s) => (size(s) > 1024 ? null : (bech32(s, 'lnurl') ?? lightningAddress(s)))],
};
const LISTS = { addresses: [8, (s) => (isDogecoinAddress(s) ? s : null)], featured: [6, inscription] };

/** Is this a site map: 1 to 2000 paths, each with an inscription? One bad entry voids it (§7.1). */
export const isSiteMap = (map) =>
  isObject(map) && Object.keys(map).length > 0 && Object.keys(map).length <= 2000 &&
  Object.entries(map).every(([path, id]) =>
    path.startsWith('/') && new TextEncoder().encode(path).length <= 256 && !/[\p{White_Space}\p{Cc}?#\\]/u.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..') && typeof id === 'string' && inscription(id) !== null);

/** The records a body writes. `''`, `[]` and `txt: null` clear one. `site: 'this'` is a body that is itself the site. */
function readRecords(json, name) {
  const out = {};
  for (const [key, [names, check]] of Object.entries(TEXT)) {
    const raw = recordText(json, ...names);
    if (raw === undefined) continue;
    const value = trim(raw) && check(trim(raw), name);
    if (value !== null) out[key] = value;
  }
  // A `site` that was written decides, also when it clears or is not valid.
  if (recordText(json, ...TEXT.site[0]) === undefined && isSiteMap(json.map)) out.site = 'this';
  for (const [key, [most, check]] of Object.entries(LISTS)) {
    if (!Array.isArray(json[key])) continue;
    const good = [...new Set(json[key].map((v) => (typeof v === 'string' ? check(trim(v)) : null)).filter(Boolean))].slice(0, most);
    if (good.length || !json[key].length) out[key] = good;
  }
  if (json.txt === null) out.txt = null;
  else if (isObject(json.txt) && Object.keys(json.txt).length <= 8) {
    const good = Object.entries(json.txt)
      .filter(([k, v]) => /^[a-z0-9-]{1,32}$/.test(k) && typeof v === 'string' && size(trim(v)) <= 280)
      .map(([k, v]) => [k, trim(v)]);
    if (good.length) out.txt = Object.fromEntries(good);
  }
  return out;
}

/** The records of a name after a config that writes `next`. */
export function overlay(now, next) {
  const out = { ...now, ...next };
  if (next.txt) out.txt = { ...now.txt, ...next.txt };
  if (out.txt) out.txt = Object.fromEntries(Object.entries(out.txt).filter(([, v]) => v !== '').sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const [key, v] of Object.entries(out)) {
    if (v === '' || v === null || (Array.isArray(v) && !v.length) || (isObject(v) && !Object.keys(v).length)) delete out[key];
  }
  return out;
}
