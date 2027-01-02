import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelProvider } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, done } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { postTestMessage } from '../../test-utils/post-test-message.ts';
import { readTestMessages } from '../../test-utils/read-test-messages.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

export interface CallHostPlan {
  // Holds the store and its root key. The first start puts an installed store there.
  readonly folder: string;

  // Where the probe tool asks; a service that never answers holds the tool use open.
  readonly serviceURL: string;
  readonly provider: ModelProvider;

  // The service's HTTP client; the test that starts the host passes its own fetch.
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

// What a test reads back of the conversation and the loop's record of the turn.
export interface CallState {
  readonly texts: readonly (string | null)[];
  readonly entries: readonly { readonly kind: string; readonly detail: unknown }[];
}

// The name the model calls the probe operation by.
export const PROBE_TOOL_NAME = 'probe_wait';
const DEPS = { clock: systemClock, ids: systemIDs, log: throwHookFailure };

// The standard distribution's host plan, with one synthetic tool added to the assistant's reach
// that waits on a service, started on a SQLite file as the distribution starts it. A test stops the
// host while the tool waits, and starts it again on the same file.
export async function startCallHost(plan: CallHostPlan) {
  const config = {
    dataPath: join(plan.folder, 'nixie.db'),
    rootKeyPath: join(plan.folder, 'root.key'),
    homeZone: 'UTC',
    ownerName: 'Robin',
  };

  if (!existsSync(config.dataPath)) {
    await writeInstalledStore(plan.folder);
  }

  const started = await startTestNixie({
    config,
    deps: {
      ...DEPS,
      model: {
        ...buildScriptedModels(),
        harness: () => plan.provider,
      },
    },
    add: () => ({ features: [buildProbeFeature(plan)], rows: { 'probe.wait': ['conversation'] } }),
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;
  const owner = nixie.you;

  return {
    host: nixie.host,
    post: (text: string) => postTestMessage(owner, { message: text }),
    readState: async (): Promise<CallState> => {
      // The transcript first, so a turn it shows as ended has its reply in the conversation read.
      const transcript = await owner.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });
      const read = await readTestMessages(owner);

      invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);
      invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

      return {
        texts: read.value.map((message) => message.text),
        entries: transcript.value.map((entry) => ({ kind: entry.kind, detail: entry.detail })),
      };
    },
  };
}

function buildProbeFeature(plan: CallHostPlan) {
  const kit = defineFeature<object>()({ name: 'probe', subjects: {}, migrations: [] });

  const wait = kit.operation({
    description: 'Asks the test service about a word, and waits for its answer.',
    input: z.object({ word: z.string() }),
    output: z.object({ answer: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Ask about ${input.word}.`, fields: [] }),
    prepare: async (input, context) => {
      const response = await plan.fetch(new URL(`/words/${input.word}`, plan.serviceURL), {
        signal: context.signal,
      });

      return response.text();
    },
    apply: (_tx, _input, prepared) => Promise.resolve(done({ answer: prepared })),
  });

  return kit.feature({ operations: { 'probe.wait': wait } });
}
