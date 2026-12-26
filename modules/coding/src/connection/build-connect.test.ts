import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test.each([
  { targets: ['bad name/default'] },
  { targets: ['Studio/default'] },
  { targets: ['1studio/default'] },
  { targets: ['bad_name/default'] },
  { targets: [`${'a'.repeat(32)}/default`] },
  { targets: ['studio'] },
  { targets: ['studio/'] },
  { targets: ['/default'] },
  { targets: ['studio /default'] },
  { targets: ['studio/default', 'attic'] },
])('it refuses the machines $targets, names the form, and connects nothing', async (row) => {
  const ctx = await startCodingHost();
  const result = await ctx.connect({ targets: row.targets });
  const read = await ctx.readAs(null, 'coding.read-service', {});

  expect({ result, read }).toMatchObject({
    result: {
      kind: 'invalid',
      issues: [{ message: 'write each machine as daemon/target, such as studio/default' }],
    },
    read: { service: null },
  });
});

test('it takes a machine whose target holds a slash of its own', async () => {
  const ctx = await startCodingHost();

  const targets = ['studio/bench/left', `s-1${'a'.repeat(28)}/default`];

  await ctx.connect({ targets });

  const read = await ctx.readAs(null, 'coding.read-service', {});

  expect(read).toMatchObject({ service: { targets } });
});
