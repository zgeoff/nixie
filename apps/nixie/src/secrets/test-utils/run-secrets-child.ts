// nixie's process in the secrets heavy test. `renew` reads the inbox and `remove` disconnects, then
// each holds for the kill. `finish` disconnects what is kept and prints the account once its
// removal is written. `stream` disconnects with the feed open, and prints what the feed did next.
import { readFile } from 'node:fs/promises';
import { openTestNetwork } from '@heynixie/network/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startSecretsHost } from './start-secrets-host.ts';
import type { StartedSecretsHost } from './start-secrets-host.ts';

const settleCheckMs = 20;

const [
  mode = '',
  dataPath = '',
  providerOrigin = '',
  mailOrigin = '',
  caPath = '',
  holdText = 'none',
  readText = '',
] = process.argv.slice(2);

const hold = z.enum(['none', 'after-token', 'before-revoke', 'after-revoke']).parse(holdText);

const ca = await readFile(caPath, 'utf8');

// The test's one site answers every host name on loopback, which the network reaches only because
// the range names it.
const network = openTestNetwork(
  { resolveHost: () => Promise.resolve(['127.0.0.1']), deniedRanges: [] },
  ca,
).allowing(() => Promise.resolve('127.0.0.1/32'));

const started = await startSecretsHost({
  dataPath,
  providerOrigin,
  mailOrigin,
  atMs: 0,
  hold,
  network,
  ids: {
    uuid: () => crypto.randomUUID(),
    bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  },
  sayHeld: async (point) => {
    await network.fetch(`${providerOrigin}/holds/${point}`, { method: 'POST' });
  },
});

if (mode === 'renew') {
  const account = await connectOnce(started);
  const result = await started.read(account);

  console.log(JSON.stringify({ kind: result.kind }));

  await new Promise(() => {});
}

if (mode === 'remove') {
  const account = await connectOnce(started);

  await started.disconnect(account);

  await new Promise(() => {});
}

if (mode === 'finish') {
  const before = await started.list();
  const sealedBefore = await started.countSealedValues();

  const kept = before.kept[0]?.ref;
  const read = kept !== undefined && readText === 'read' ? await started.read(kept) : null;

  const afterRead = await started.list();

  if (kept !== undefined) {
    await started.disconnect(kept);
  }

  const removed = await waitForRemoval(started);
  const after = await started.list();
  const sealed = await started.countSealedValues();

  await started.host.stop();

  console.log(JSON.stringify({ before, sealedBefore, read, afterRead, after, removed, sealed }));
}

if (mode === 'stream') {
  const account = await connectOnce(started);
  const feed = await started.openFeed(account);

  const reader = feed.body?.getReader();

  invariant(reader !== undefined, 'the feed has no body');

  const first = await reader.read();

  await started.disconnect(account);

  const [next] = await Promise.allSettled([reader.read()]);

  await started.host.stop();

  console.log(
    JSON.stringify({
      first: first.value instanceof Uint8Array ? new TextDecoder().decode(first.value) : '',
      next: next.status === 'rejected' ? String(next.reason) : 'more',
    }),
  );
}

// The one account, connected on the first start only.
async function connectOnce(host: StartedSecretsHost): Promise<string> {
  const list = await host.list();

  return list.kept[0]?.ref ?? host.connect('refresh-token-sorrel-1');
}

// Waits until the service has written what became of the removal. The heavy lane's limit ends a
// removal that never ends.
async function waitForRemoval(host: StartedSecretsHost): Promise<readonly unknown[]> {
  let removed = await host.readRemovedEvents();

  while (removed.length === 0) {
    await Bun.sleep(settleCheckMs);

    removed = await host.readRemovedEvents();
  }

  return removed;
}
