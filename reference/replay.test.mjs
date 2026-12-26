/** Every attack of `regtest/scenarios.mjs` on a chain in memory. `node regtest/run.mjs` does the same on two real nodes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chain } from '../regtest/chain.mjs';
import { buildBlock, splitBlock } from '../regtest/core.mjs';
import { scenarios } from '../regtest/scenarios.mjs';

const chain = new Chain();
await chain.start();
for (const [title, run] of Object.entries(scenarios)) await test(title, () => run(chain));

await test('a block of the private chain is read back as it was made', () => {
  const block = chain.blocks.find((b) => b.length > 3);
  assert.deepEqual(splitBlock(buildBlock('00'.repeat(32), 1_800_000_000, block).hex), block);
});
