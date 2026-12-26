// Run: node browser/build.mjs. Packs the browser into one file with nothing to load: browser/doge-browser.html
import { readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const parts = ['../reference/resolve.mjs', '../reference/verify.mjs', './app.mjs', './qr.mjs', './viewers.mjs', './ui.mjs'];

/** Joins the files as they are: no names are changed, so the inscribed code can be read and compared. */
export function pack() {
  const code = parts
    .map((path) => read(path)
      .replace(/^import .*;\n/gm, '')
      .replace(/^export /gm, '')
      // Whole-line comments stay in the repo.
      .replace(/^\s*\/\*\*[\s\S]*?\*\/\n/gm, '')
      .replace(/^\s*\/\/.*\n/gm, '')
      .replace(/^ +/gm, (s) => ' '.repeat(s.length / 2))
      .replace(/\n{2,}/g, '\n'))
    .join('');
  if (/<\/script/i.test(code)) throw new Error('the code would close its own script tag');
  return read('./page.html').replace('/*APP*/', () => `\n${code}`).trimEnd();
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())) {
  const html = pack();
  writeFileSync(new URL('./doge-browser.html', import.meta.url), html);
  console.log(`browser/doge-browser.html: ${Buffer.byteLength(html).toLocaleString('en-US')} bytes`);
}
