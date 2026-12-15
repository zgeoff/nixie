import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedPolicy } from '@heynixie/fixtures';
import { startLedger } from './start-ledger.ts';
import { copyDependencyClosure } from './test-utils/copy-dependency-closure.ts';

async function setupTest() {
  const server = startLedger({
    policy: fixedPolicy({ 'ledger.record': 'allow', 'ledger.list': 'allow' }),
    actor: { id: 'bookkeeper', role: 'owner' },
  });

  onTestFinished(async () => {
    await server.stop();
  });

  const ready = await server.ready;

  return { manual: ready.manual, app: ready.app };
}

test('it records and lists a manual entry with no purchasing, vault or browser package', async () => {
  const ctx = await setupTest();

  const run = await ctx.manual.run(async (api) => {
    await api.ledger.record({ memo: 'Seed trays', amount: 12 });

    return api.ledger.list({});
  });

  expect(run).toStrictEqual({
    kind: 'done',
    result: [{ id: expect.any(String), memo: 'Seed trays', amount: 12 }],
    steps: [
      expect.objectContaining({ operation: 'ledger.record', outcome: 'done' }),
      expect.objectContaining({ operation: 'ledger.list', outcome: 'done' }),
    ],
  });
});

test('it has no purchasing operation in the ledger client type', async () => {
  const ctx = await setupTest();

  type Api = Parameters<Parameters<typeof ctx.manual.run>[0]>[0];

  expectTypeOf<Api>().not.toHaveProperty('purchasing');
});

test('it fails a guessed purchasing operation at dispatch in the ledger build', async () => {
  const ctx = await setupTest();

  const run = await ctx.manual.run(async (api) => {
    const client: unknown = Reflect.get(api, 'purchasing');

    const reachable =
      (typeof client === 'object' || typeof client === 'function') && client !== null;

    const buy: unknown = reachable ? Reflect.get(client, 'buy') : undefined;

    if (typeof buy === 'function') {
      await Promise.allSettled([Reflect.apply(buy, undefined, [{}])]);
    }

    return 'unreached';
  });

  expect(run).toMatchObject({
    kind: 'stopped',
    steps: [{ operation: 'purchasing.buy', outcome: 'failed' }],
  });
});

test('it declares a dependency closure with no purchasing, vault, browser or merchant package', () => {
  const target = mkdtempSync(join(tmpdir(), 'ledger-closure-'));

  onTestFinished(() => {
    rmSync(target, { recursive: true, force: true });
  });

  expect(copyDependencyClosure(join(import.meta.dir, '..'), target)).toStrictEqual([
    '@heynixie/core',
    '@heynixie/distribution-ledger',
    '@heynixie/fixtures',
    '@heynixie/ledger',
  ]);
});

test('it records a manual entry from a folder that holds only its declared packages', () => {
  const target = mkdtempSync(join(tmpdir(), 'ledger-alone-'));

  onTestFinished(() => {
    rmSync(target, { recursive: true, force: true });
  });

  copyDependencyClosure(join(import.meta.dir, '..'), target);

  writeFileSync(
    join(target, 'main.ts'),
    `import { startLedger } from '@heynixie/distribution-ledger';
import { fixedPolicy } from '@heynixie/fixtures';
const server = startLedger({ policy: fixedPolicy({ 'ledger.record': 'allow' }), actor: { id: 'bookkeeper', role: 'owner' } });
const { manual } = await server.ready;
const run = await manual.run((api) => api.ledger.record({ memo: 'Seed trays', amount: 12 }));
const purchasing = await import('@heynixie/purchasing').then(() => 'present', () => 'absent');
console.log(JSON.stringify({ kind: run.kind, purchasing, stop: (await server.stop()).ok }));
`,
  );

  const child = Bun.spawnSync(['bun', 'main.ts'], { cwd: target });

  expect({ exitCode: child.exitCode, stdout: child.stdout.toString().trim() }).toStrictEqual({
    exitCode: 0,
    stdout: JSON.stringify({ kind: 'done', purchasing: 'absent', stop: true }),
  });
});
