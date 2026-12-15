import { onTestFinished } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, writePlaceLevelInTransaction } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import type { PlaceContext, PlaceLevelWrite } from '@heynixie/policy/place';
import { buildPolicyCall } from '@heynixie/policy/test-utils';
import { buildTestRunSettings, buildTestTaskRunners } from '@heynixie/tasks/test-utils';
import { toolCalledCodec } from '@heynixie/tools/records';
import invariant from 'tiny-invariant';
import { runDefinitionsSeed } from '../definition/run-definitions-seed';
import { makePlaceSeed } from '../place/make-place-seed';
import type { SeedParts } from '../seed/run-queued-seed';
import { createServerContext } from '../server/create-server-context';
import { buildStartState } from '../utils/build-start-state';
import { makeServerDecisions } from '../utils/make-server-decisions';
import { startTestLog } from './start-test-log';

// A server with its definitions seeded, so a write of the places directory edits the place rules
// and puts the snapshot that holds them in force, as the running server does.
export async function startPlacesHarness() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-places-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const started = await startTestLog(dataDir);

  stack.defer(() => started.writer.stop());

  const root = join(dataDir, 'definitions');

  await mkdir(root);
  await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const context = await createServerContext(started.writer, started.deploymentKey, {
    bodyFieldReaders: [],
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'Europe/Lisbon',
    features: [],
    runners: buildTestTaskRunners(),
  });

  const parts: SeedParts = {
    config: {},
    context: context.apiContext,
    source: createPathSource({ directory: root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({
      rules: [],
      tools: [
        {
          name: 'web.fetch',
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: {},
        },
      ],
    }),
    inForce: context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  await runDefinitionsSeed(parts);

  const log = context.apiContext.log;

  const writing = {
    log,
    definitions: context.apiContext.definitions,
    runInForce: makePlaceSeed(parts, null),
  };

  const places: PlaceContext = {
    ...writing,
    writeLevel: (tx, write) => writePlaceLevelInTransaction(tx, writing, write),
  };

  const decide = makeServerDecisions({
    log,
    readOwnerAddress: () => Promise.resolve(null),
  })(() => ({
    effects: ['fetch'],
    destinations: ['url'],
    amount: null,
    content: [],
    results: {},
  }));

  return {
    log,
    writer: started.writer,
    root,
    places,
    parts,
    readSnapshotHash: () => context.apiContext.definitions().snapshotHash,
    decideFetch: (url: string) =>
      decide(
        buildPolicyCall({
          tool: 'web.fetch',
          toolList: ['web.fetch'],
          args: { url },
          destinations: [{ value: url }],
          snapshot: context.apiContext.definitions().snapshotHash,
        }),
      ),

    // gives a place a level through the writer of the server, as an approval or the page does
    setLevel: async (write: Omit<PlaceLevelWrite, 'addedBy' | 'isUnblocking' | 'isLowering'>) => {
      const result = await withWriteTransaction(log.writer, (tx) =>
        places.writeLevel(tx, { addedBy: 'you', isUnblocking: true, isLowering: true, ...write }),
      );

      invariant(
        result.status === 'added' || result.status === 'raised' || result.status === 'lowered',
      );

      invariant(result.placeID !== null);

      return result.placeID;
    },
    recordCall: async () => {
      const [called] = await writeRecords(log, [
        {
          kind: toolCalledCodec.kind,
          definitions: context.apiContext.definitions(),
          thread: 'conversation',
          payload: toolCalledCodec.encode({
            callID: 'call-1',
            runID: 'run-1',
            toolUseID: 'toolu_1',
            tool: 'web.fetch',
            model: 'claude-test-1',
            profile: 'chat-direct',
          }),
        },
      ]);

      invariant(called);

      return called.sequence;
    },
  };
}
