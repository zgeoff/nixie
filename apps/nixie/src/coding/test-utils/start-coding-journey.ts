import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { openNetwork } from '@heynixie/network';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { getTestAgent } from '../../test-utils/get-test-agent.ts';
import { buildStandInNetwork } from '../../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

// The standard distribution with its own way to a coding service, the real network and a fake gateway
// that answers at https://coding.example for one key. It stops when the test ends.
export async function startCodingJourney() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-coding-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = buildJourneyClock(Date.parse('2027-01-04T00:00:00Z'));

  const gateway = startFakeATCGateway({
    token: 'pear-pear-pear-pear',
    daemons: ['studio'],
    now: clock.now,
  });

  stack.defer(gateway.stop);

  const network = buildStandInNetwork(
    openNetwork({
      hostAddresses: [],
      deniedRanges: [],
      localOrigins: [],
      resolveHost: () => Promise.reject(new Error('the journey leaves this machine for nothing')),
    }),
    { 'https://coding.example': gateway.url },
  );

  const store = await writeInstalledStore(folder);

  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    network,
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => buildScriptedProvider([]).provider },
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const act = async (operation: string, input: unknown) => {
    const became = await nixie.you.actByName(operation, input);

    invariant(became.kind === 'done', `${operation} ended ${JSON.stringify(became)}`);

    return became.value;
  };

  const assistant = nixie.host.capability(
    getTestAgent(nixie),
    ['coding.start', 'coding.find-sessions'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  return {
    act,
    assistant,
    gateway,
    connect: (key: string) =>
      act('coding.connect', {
        url: 'https://coding.example',
        key,
        principal: 'nixie',
        targets: ['studio/default'],
      }),
  };
}
