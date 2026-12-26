import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { readStoredTexts } from './read-stored-texts.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-texts-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);

  // Keeps a password in the vault of a nixie on the store, and stops that nixie.
  const keepPassword = async (password: string) => {
    const started = await startNixieHost(
      { ...store, homeZone: 'UTC' },
      { clock: systemClock, ids: systemIDs, log: throwHookFailure },
    );

    invariant(started.kind === 'started', 'the host did not start');

    const added = await started.nixie.you.act('vault.add', {
      kind: 'password',
      label: 'Seed library',
      sites: ['https://library.example'],
      username: 'marlow',
      password,
      isAssistantOwned: false,
    });

    await started.nixie.stop({ graceMs: 0 });

    return added.kind;
  };

  return { store, keepPassword };
}

test('it opens every payload of the store, and leaves the kinds it is given closed', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keepPassword('orchard-gate-plum-41');
  const all = await readStoredTexts(ctx.store, []);
  const closed = await readStoredTexts(ctx.store, ['secrets.secret-stored']);

  const holders = all.filter((one) => one.text.includes('orchard-gate-plum-41'));

  expect({
    kept,
    holders: holders.map((one) => one.name),
    hasLabel: closed.some((one) => one.text.includes('Seed library')),
    left: closed.filter((one) => one.text.includes('orchard-gate-plum-41')),
  }).toStrictEqual({
    kept: 'done',
    holders: ['secrets.secret-stored'],
    hasLabel: true,
    left: [],
  });
});
