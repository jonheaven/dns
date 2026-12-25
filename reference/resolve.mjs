/**
 * Open a Dogecoin name: `jon.doge` or `@jon`, and a path, to the thing a browser should show.
 *
 * One file, no dependencies, public domain (CC0). Copy it into your browser, arcade, wallet or site. It follows spec
 * §7.1 and §7.3 and is checked by `resolve.test.mjs` against `../vectors/conformance.json`.
 *
 * It talks to nobody. You give it two functions, so it works with any index and any content host:
 *
 *   records(name) → the name's records ({ url, site, cname, ... }, `{}` when it has none), or null when nobody holds it
 *   content(id)   → the inscription's text when it is JSON or plain text, or null for anything else
 *
 * Showing the result safely is your part: see "What a client must do" in spec §7.3.
 */

const ID = /^[0-9a-f]{64}i\d+$/i;
const BAD_PATH = /[\p{White_Space}\p{Cc}?#\\]/u;
const MAX_FILES = 2000;

/** Only ASCII letters change case: `@Ðoge` and `@ðoge` are different handles. */
const lower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * @returns one of
 *   { kind: 'unregistered', name }                 nobody holds the name
 *   { kind: 'link', name, from, url }              show where it goes, then let the visitor continue
 *   { kind: 'page', name, from, id }               show this inscription, sandboxed
 *   { kind: 'not-found', name, from, path }        the site has no such page
 *   { kind: 'profile', name, records }             no site: draw a page from the name's own records
 * `from` is the name the site belongs to. When it differs from `name`, show both.
 */
export async function openName(rawName, path, { records, content }) {
  const name = lower(String(rawName).trim());
  const own = await records(name);
  if (!own) return { kind: 'unregistered', name };

  let from = name;
  let { url, site } = own;
  if (!url && !site) {
    // One step only. The other name lends its url or site and nothing else, and its own alias is never followed.
    const other = aliasOf(name, own.cname);
    const theirs = other ? await records(other) : null;
    if (theirs && (theirs.url || theirs.site)) {
      from = other;
      ({ url, site } = theirs);
    }
  }

  if (url && /^https?:\/\//i.test(url)) return { kind: 'link', name, from, url };
  if (!site) return { kind: 'profile', name, records: own };

  const text = await content(site);
  const map = typeof text === 'string' ? parseSiteMap(text) : null;
  if (!map) return { kind: 'page', name, from, id: site };
  const id = fileAt(map, path || '/');
  return id ? { kind: 'page', name, from, id } : { kind: 'not-found', name, from, path };
}

/** The other name, when `cname` is a different name of the same kind. */
export function aliasOf(name, cname) {
  const other = lower(String(cname ?? '').trim());
  return other && other !== name && other.startsWith('@') === name.startsWith('@') ? other : null;
}

/** A site map from an inscription's text, or null when it is an ordinary page (spec §7.1). */
export function parseSiteMap(text) {
  // A trailing comma is allowed, because indexers allow it (spec §5.2).
  for (const json of [text, text.replaceAll(',}', '}').replaceAll(',]', ']')]) {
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

function pathOk(path) {
  return (
    path.startsWith('/') &&
    new TextEncoder().encode(path).length <= 256 &&
    !BAD_PATH.test(path) &&
    !path.split('/').some((part) => part === '.' || part === '..')
  );
}

/** The inscription that answers a path, or null (spec §7.1 "Lookup"). Pass the path decoded, without ? or #. */
export function fileAt({ files, entry }, path) {
  const bare = path.replace(/\/+$/, '');
  const tries = bare ? [path, bare, `${bare}.html`, `${bare}/index.html`] : ['/', entry, '/index.html'];
  for (const t of tries) if (t && files.has(t)) return files.get(t);
  return null;
}
