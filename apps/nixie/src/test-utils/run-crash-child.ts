// The heavy test runs this with `hold` (start, print ready, wait) or `forget-then-die` (forget on
// a store that never scrubs, then SIGKILL itself before stop).
import { start } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildNixieFeatures, nixieGrants } from '../build-nixie-features.ts';
import { openNixieKeyRing } from '../open-nixie-key-ring.ts';
import { buildNixiePolicy } from '../rules/build-nixie-policy.ts';
import { startNixie } from '../start-nixie.ts';

const [mode, dataPath = '', rootKeyPath = '', atMs = '0', reminderID = ''] = process.argv.slice(2);
const clock = manualClock(Number(atMs));

if (mode === 'hold') {
  const started = await startNixie({ dataPath, rootKeyPath }, { clock });

  const line = started.kind === 'running' ? 'ready' : `failed ${started.step}: ${started.error}`;

  console.log(line);

  await new Promise(() => {});
}

if (mode === 'forget-then-die') {
  const started = await start(async (scope) => {
    const opened = openNixieKeyRing(rootKeyPath);

    invariant(opened.kind === 'opened', 'the root key did not open');

    const store = await scope.open('store', () => {
      const result = openSqliteStore(dataPath);

      invariant(result.kind === 'opened', 'the store did not open');

      const inner = result.store;

      return {
        transaction: inner.transaction.bind(inner),
        readCatalog: inner.readCatalog.bind(inner),
        writeLedger: inner.writeLedger.bind(inner),
        scrub: () => {},
        close: () => {
          inner.close();
        },
      };
    });

    const keywordIndex = await scope.open('keyword-index', () => openKeywordIndex());

    return {
      store,
      keyRing: opened.keyRing,
      features: buildNixieFeatures({ keywordIndex }),
      policy: buildNixiePolicy([]),
      clock,
    };
  });

  invariant(started.kind === 'running', 'the host did not start');

  const owner = started.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  const result = await started
    .client(owner, nixieGrants.owner)
    .call('reminders.forget', { reminderID });

  console.log(JSON.stringify(result));
  process.kill(process.pid, 'SIGKILL');
}
