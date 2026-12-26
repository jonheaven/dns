/**
 * Plays every scenario on two real Dogecoin Core nodes. Run: node regtest/run.mjs
 *
 * Needs Dogecoin Core 1.14.9 or later; set DOGECOIND to its dogecoind when it is somewhere unusual. It makes a private chain
 * in a temporary folder and takes it away afterwards. The outcome goes to regtest/results.json.
 */
import { writeFileSync } from 'node:fs';
import { Chain } from './chain.mjs';
import { Core } from './core.mjs';
import { scenarios } from './scenarios.mjs';

const core = new Core();
const results = [];
try {
  await core.start();
  const chain = new Chain({ core });
  await chain.start();
  console.log(`Two nodes, ${core.version}`);
  for (const [title, run] of Object.entries(scenarios)) {
    const error = await run(chain).then(() => null, (e) => e);
    results.push({ title, holds: !error, ...(error && { error: String(error.message).slice(0, 400) }) });
    console.log(`${error ? 'BROKEN' : 'holds '}  ${title}${error ? `\n        ${error.message}` : ''}`);
  }
  const held = results.filter((r) => r.holds).length;
  const summary = { core: core.version, relay: 'acceptnonstdtxn=0', nodes: 2, blocks: chain.height, held, of: results.length, results };
  writeFileSync(new URL('./results.json', import.meta.url), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${held} of ${results.length} hold. regtest/results.json`);
  if (held < results.length) process.exitCode = 1;
} finally {
  await core.stop();
}
