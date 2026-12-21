import { expect, test } from 'bun:test';
import { buildTestGarden } from '../kernel-ops/test-utils/build-test-garden.ts';
import { readTestKernel } from './read-test-kernel.ts';
import { startTestHost } from './start-test-host.ts';

async function setupTest() {
  const garden = buildTestGarden({ label: 'a bed' });

  const testHost = await startTestHost({ features: [garden] });

  return {
    testHost,
    plant: (name: string) => testHost.capability().act('garden.plant', { name }),

    // The operation of each action the kernel holds, and the name it installed for garden.plant.
    readOperations: (host: typeof testHost) =>
      readTestKernel(host, async (context, ktx) => {
        const rows = await ktx.db.selectFrom('kernel_actions').select('operation').execute();

        return {
          rows: rows.map((row) => row.operation),
          installed: context.operations.get('garden.plant')?.name,
        };
      }),
  };
}

test("it runs its work in the kernel's own read transaction, over what the host wrote", async () => {
  const ctx = await setupTest();

  await ctx.plant('herbs');

  const operations = await ctx.readOperations(ctx.testHost);

  expect(operations).toStrictEqual({ rows: ['garden.plant'], installed: 'garden.plant' });
});

test('it reads the kernel of a restarted host, over what the first host wrote', async () => {
  const ctx = await setupTest();

  await ctx.plant('herbs');

  const restarted = await ctx.testHost.restart();
  const operations = await ctx.readOperations(restarted);

  expect(operations).toStrictEqual({ rows: ['garden.plant'], installed: 'garden.plant' });
});
