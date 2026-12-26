/**
 * Open a Dogecoin name: `jon.doge` or `@jon`, and a path, to the thing a browser should show.
 *
 * One file, no dependencies, public domain (CC0). Copy it into your browser, arcade, wallet or site. It follows spec
 * §7.1 and §7.3 and is checked by `resolve.test.mjs` against `../vectors/conformance.json`.
 *
 * It talks to nobody. You give it two functions, so it works with any index and any content host:
 *
 *   records(name) → the name's records ({ url, site, cname, ... }, `{}` when it has none), or null when nobody holds it.
 *                   A subname (§5.9) is asked for the same way: null when it has no records
 *   content(id)   → the inscription's text when it is JSON or plain text, or null for anything else
 *
 * Showing the result safely is your part: see "What a client must do" in spec §7.3.
 */

const ID = /^[0-9a-f]{64}i\d+$/i;
const BAD_PATH = /[\p{White_Space}\p{Cc}?#\\]/u;
/** A comma right before a closing bracket, or a text in quotes, which is left as it is (spec §5.2). */
const TRAILING = /"(?:[^"\\]|\\.)*"|,(?=[ \t\r\n]*[}\]])/gs;
const MAX_FILES = 2000;
/** Site maps opened to answer one path, counting the first (spec §7.1 "Folders"). */
const MAX_MAPS = 8;

/** Only ASCII letters change case: `@Ðoge` and `@ðoge` are different handles. */
const lower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * @returns one of
 *   { kind: 'unregistered', name }                 nobody holds the name
 *   { kind: 'no-subname', name, parent }           `pay.jon.doge` when nobody wrote it: it is not free to claim
 *   { kind: 'link', name, from, url }              show where it goes, then let the visitor continue
 *   { kind: 'page', name, from, id, website }      show this inscription, sandboxed
 *   { kind: 'not-found', name, from, path, id, website }  no such page; `id` is the site's own error page, or null
 *   { kind: 'profile', name, records }             no site: draw a page from the name's own records
 * `from` is the name the site belongs to. When it differs from `name`, show both. `website` is the `url` of that name,
 * or null: offer it beside the site as an ordinary website, and open it apart from inscribed pages.
 */
export async function openName(rawName, path, { records, content }) {
  const name = lower(String(rawName).trim());
  const own = await records(name);
  const parent = parentOf(name);
  if (!own) return parent ? { kind: 'no-subname', name, parent } : { kind: 'unregistered', name };

  let from = name;
  let { url, site } = own;
  if (!url && !site) {
    // One step only. The other name lends its site and url and nothing else, and its own alias is never followed.
    const other = aliasOf(name, own.cname);
    const theirs = other ? await records(other) : null;
    if (theirs && (theirs.url || theirs.site)) {
      from = other;
      ({ url, site } = theirs);
    }
  }

  const website = url && /^https?:\/\//i.test(url) ? url : null;
  if (!site) return website ? { kind: 'link', name, from, url } : { kind: 'profile', name, records: own };

  const text = await content(site);
  const map = typeof text === 'string' ? parseSiteMap(text) : null;
  if (!map) return { kind: 'page', name, from, id: site, website };
  const id = await findFile(map, path || '/', content);
  if (id) return { kind: 'page', name, from, id, website };
  return { kind: 'not-found', name, from, path, id: await findFile(map, '/404', content), website };
}

/** `jon.doge` for the subname `pay.jon.doge`, or null for a name (spec §5.9). */
export const parentOf = (name) => (/^[^@].*\..*\./.test(name) ? name.split('.').slice(-2).join('.') : null);

/** Where to pay: a name pays its `address`, else its holder. A subname pays its own `address` or nobody (spec §5.9). */
export const payTo = (name, records, holder) => records.address || (parentOf(name) ? null : holder) || null;

/** The other name, when `cname` is a different name of the same kind. */
export function aliasOf(name, cname) {
  const other = lower(String(cname ?? '').trim());
  return other && other !== name && other.startsWith('@') === name.startsWith('@') && !parentOf(other) ? other : null;
}

/** A site map from an inscription's text, or null when it is an ordinary page (spec §7.1). */
export function parseSiteMap(text) {
  // A trailing comma is allowed, because indexers allow it (spec §5.2).
  for (const json of [text, text.replace(TRAILING, (m) => (m === ',' ? '' : m))]) {
    let body;
    try {
      body = JSON.parse(json);
    } catch {
      continue;
    }
    return siteMapFrom(body);
  }
  return null;
}

function siteMapFrom(body) {
  if (!isObject(body)) return null;
  // A name's config may keep its fields inside `config`; the top level wins (spec §5.3).
  if (/^(dns|at)$/i.test(String(body.p)) && isObject(body.config)) body = { ...body.config, ...body };
  if (!isObject(body.map)) return null;
  const rows = Object.entries(body.map);
  if (!rows.length || rows.length > MAX_FILES) return null;
  // One bad entry voids the map, so every reader agrees on what is a site.
  if (!rows.every(([path, id]) => pathOk(path) && typeof id === 'string' && ID.test(id.trim()))) return null;
  const files = new Map(rows.map(([path, id]) => [path, id.trim().toLowerCase()]));
  const entry = typeof body.entry === 'string' && body.entry ? body.entry : null;
  return { files, entry: entry && !entry.startsWith('/') ? `/${entry}` : entry };
}

export function pathOk(path) {
  return (
    path.startsWith('/') &&
    new TextEncoder().encode(path).length <= 256 &&
    !BAD_PATH.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..')
  );
}

/** The inscription this map itself lists for a path, or null (spec §7.1 "Lookup"). Folders are for `findFile`. */
export function fileAt({ files, entry }, path) {
  const bare = path.replace(/\/+$/, '');
  const tries = bare ? [path, bare, `${bare}.html`, `${bare}/index.html`] : ['/', entry, '/index.html'];
  for (const t of tries) if (t && !t.endsWith('/*') && files.has(t)) return files.get(t);
  return null;
}

/** The longest folder a path is in, and the path inside it, or null (spec §7.1 "Folders"). */
export function folderAt({ files }, path) {
  let best = null;
  for (const [key, id] of files) {
    if (!key.endsWith('/*')) continue;
    const folder = key.slice(0, -2);
    if (path !== folder && !path.startsWith(`${folder}/`)) continue;
    if (!best || folder.length > best.folder.length) best = { folder, id, path: path.slice(folder.length) || '/' };
  }
  return best;
}

/** The inscription that answers a path, folders included, or null. Pass the path decoded, without ? or #. */
export async function findFile(map, path, content) {
  for (let opened = 1; ; opened++) {
    const id = fileAt(map, path);
    if (id) return id;
    const inside = folderAt(map, path);
    if (!inside || opened === MAX_MAPS) return null;
    const text = await content(inside.id);
    const next = typeof text === 'string' ? parseSiteMap(text) : null;
    // A folder that is one inscription, not a map, answers every path in it.
    if (!next) return inside.id;
    map = next;
    path = inside.path;
  }
}
