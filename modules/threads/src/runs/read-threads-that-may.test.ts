import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { buildMarket, startTestHost } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildScripts, buildYard } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const desk = buildDesk({ model: () => Promise.resolve({ text: '' }) });
  const bench = buildBench({});
  const scripts = buildScripts(() => Promise.resolve());

  const yard = buildYard({
    dig: (bed) => Promise.resolve(bed),
    fetch: (page) => Promise.resolve(page),
    plant: () => {},
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'owner',
    operationsFor: (kind) =>
      kind === 'desk' ? ['yard.dig'] : ['yard.dig', 'yard.plant', 'what market brings'],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const host = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature, bench.feature, scripts.feature, yard, buildMarket()],
    services: [service],
  });

  const readThreadsThatMay = (operations: readonly string[]) =>
    host.read(desk.feature, (tx) => desk.messages.readThreadsThatMay(tx.wired, operations));

  return {
    readThreadsThatMay,
    openDesk: (id: string) =>
      host.write(desk.feature, (tx) => desk.work.open(tx.wired, { id, cause: [] })),
    openJob: (id: string) =>
      host.write(bench.feature, (tx) => bench.work.open(tx.wired, { id, cause: [] })),

    // Narrows a job as the run of an older store did.
    writeNarrowedRun: (id: string, operations: readonly string[]) =>
      host.write(service.owner, (tx) =>
        tx.append({
          kind: 'threads.run-began',
          subject: { type: 'threads.thread', id },
          clear: { run: { type: 'bench.job', id }, operations: [...operations], onlyUses: [] },
        }),
      ),
    openScript: (id: string, startedBy: string) =>
      host.write(scripts.feature, (tx) =>
        scripts.work.open(tx.wired, { id, cause: [], startedBy }),
      ),
    finishJob: (id: string) => host.write(bench.feature, (tx) => bench.work.finish(tx.wired, id)),
    openStall: () =>
      host.capability().actByName('market.open', { name: 'stall', words: ['greet'] }),
    closeStall: () =>
      host.capability().actByName('market.close', { name: 'stall', words: ['greet'] }),
  };
}

test('it lists each open thread that may use an operation, by its column and its run', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openJob('both');
  await ctx.openJob('dig-only');
  await ctx.writeNarrowedRun('dig-only', ['yard.dig']);
  await ctx.openJob('plant-only');
  await ctx.writeNarrowedRun('plant-only', ['yard.plant']);
  await ctx.openJob('done');
  await ctx.finishJob('done');
  await ctx.openScript('script', 'plant-only');

  expect({
    dig: await ctx.readThreadsThatMay(['yard.dig']),
    plant: await ctx.readThreadsThatMay(['yard.plant']),
    either: await ctx.readThreadsThatMay(['yard.dig', 'yard.plant']),
  }).toStrictEqual({
    dig: ['both', 'dig-only', 'home'],
    plant: ['both', 'plant-only', 'script'],
    either: ['both', 'dig-only', 'home', 'plant-only', 'script'],
  });
});

test('it lists the threads that may use a brought operation until nothing brings it', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openJob('job');
  await ctx.openStall();

  const brought = await ctx.readThreadsThatMay(['stall.greet']);

  await ctx.closeStall();

  expect({ brought, gone: await ctx.readThreadsThatMay(['stall.greet']) }).toStrictEqual({
    brought: ['job'],
    gone: [],
  });
});
