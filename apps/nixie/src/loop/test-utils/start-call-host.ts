import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ModelProvider } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, done } from '@heynixie/kernel';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';

export interface CallHostPlan {
  readonly dataPath: string;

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

// One key for every host a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);
const DEPS = { clock: systemClock, ids: systemIDs };

// The standard distribution's host plan, with one synthetic tool added to the assistant's reach
// that waits on a service, started on a SQLite file as the distribution starts it. A test stops the
// host while the tool waits, and starts it again on the same file.
export async function startCallHost(plan: CallHostPlan) {
  const config = {
    dataPath: plan.dataPath,
    rootKeyPath: join(dirname(plan.dataPath), 'root.key'),
    zone: 'UTC',
    ownerName: 'Robin',
  };

  if (!existsSync(plan.dataPath)) {
    writeFileSync(config.rootKeyPath, ROOT_KEY);

    const installed = await installNixieHost(config, { ...DEPS, onCommitHookError: logError });

    invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);
  }

  const started = await startTestNixie({
    config,
    deps: {
      ...DEPS,
      onCommitHookError: logError,
      onWorkerFailure: logError,
      model: {
        bootstrap: {
          profile: {
            api: 'anthropic-messages',
            model: 'orchard-large',
            baseURL: 'https://models.orchard.test/v1',
            credential: { kind: 'api_key' },
            effort: 'medium',
            cacheLifetime: 'short',
          },
          contextWindow: 200_000,
        },
        send: fetch,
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
    post: (text: string) => owner.act('conversation.post', { text }),
    readState: async (): Promise<CallState> => {
      // The transcript first, so a turn it shows as ended has its reply in the conversation read.
      const transcript = await owner.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });
      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);
      invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

      return {
        texts: read.value.map((message) => (message.state === 'present' ? message.text : null)),
        entries: transcript.value.map((entry) => ({ kind: entry.kind, detail: entry.detail })),
      };
    },
  };
}

function logError(error: unknown): void {
  console.error(error);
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
