import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ModelProvider } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { startHost } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import type { Replay } from '@heynixie/replay';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildDeploymentModel } from '../../start/build-deployment-model.ts';
import { buildNixieSetUp } from '../../start/build-nixie-set-up.ts';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { openNixieInstallation } from '../../start/open-nixie-installation.ts';
import { openNixieKeyRing } from '../../start/open-nixie-key-ring.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildPostFeature, listPostOperations } from './build-post-feature.ts';
import type { PostPlan } from './build-post-feature.ts';

export interface ScriptHostPlan extends PostPlan {
  readonly dataPath: string;

  readonly provider: ModelProvider;
  readonly replay: Replay;
  readonly hasOnlyScripts?: boolean;

  // Left out, the system clock.
  readonly clock?: Clock;
}

const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 11);

// The standard distribution with scripts turned on, and a stand-in feature whose letters leave nixie,
// so the starter rules ask about each one.
export async function startScriptHost(plan: ScriptHostPlan) {
  const deps = { clock: plan.clock ?? systemClock, ids: systemIDs };
  const postOperations = listPostOperations(plan.upgrade);

  const config = {
    dataPath: plan.dataPath,
    rootKeyPath: join(dirname(plan.dataPath), 'root.key'),
    zone: 'UTC',
    ownerName: 'Robin',
  };

  if (!existsSync(plan.dataPath)) {
    writeFileSync(config.rootKeyPath, ROOT_KEY);

    const installed = await installNixieHost(config, { ...deps, onCommitHookError: logError });

    invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);
  }

  const key = openNixieKeyRing(config.rootKeyPath);

  invariant(key.kind === 'opened', 'the root key did not open');

  const opened = await openSqliteStore(plan.dataPath, { onCommitHookError: logError });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const installation = await openNixieInstallation(
    opened.store,
    key.keyRing,
    { mode: 'start' },
    deps,
  );

  invariant(installation.kind === 'opened', 'the installation did not open');

  const nixie = buildNixieSetUp(installation, config, {
    ...deps,
    replay: plan.replay,
    ...(plan.hasOnlyScripts === undefined ? {} : { hasOnlyScripts: plan.hasOnlyScripts }),
    model: {
      ...buildDeploymentModel({
        profile: {
          api: 'anthropic-messages',
          model: 'orchard-large',
          baseURL: 'https://models.orchard.test/v1',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
      }),
      makeProvider: () => plan.provider,
    },
  });

  // The conversation and its scripts may post. A task may not, so neither may its scripts.
  const threading = threads({
    actorID: nixie.actors.assistant.id,
    userID: nixie.actors.owner.id,
    operationsFor: (kind) => [
      ...nixie.capabilities.forKind(kind),
      ...(kind === 'tasks' ? [] : postOperations),
    ],
    exchange: { limit: 20, tells: CONVERSATION_THREAD_ID },
    isRecordSearchable: true,
  });

  const started = await startHost(installation, {
    ...nixie.setUp,
    features: [...nixie.setUp.features, buildPostFeature(plan)],
    services: [
      threading,
      ...nixie.setUp.services.filter((service) => service.key !== threading.key),
    ],
    capabilities: { rows: [...nixie.capabilities.rows, ...postOperations] },
    outbox: threading.outbox,
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.capability(nixie.actors.owner, nixie.capabilities.for('you'));

  const readQuestions = async () => {
    const questions = await owner.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    return questions.value;
  };

  return {
    owner,
    stop: () => host.stop(),
    post: (text: string) => owner.act('conversation.post', { text }),
    readQuestions,

    // Answers the oldest open question.
    answer: async (choice: 'approve' | 'reject') => {
      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'no question waits for an answer');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
      });
    },

    // Answers a question whose card may no longer draw.
    answerAny: async (choice: 'approve' | 'reject') => {
      const [question] = await readQuestions();

      invariant(question !== undefined, 'no question waits for an answer');

      const description = question.description;
      const seenDescriptionVersion = description.kind === 'drawn' ? description.version : 'none';

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion,
      });
    },

    // Each result and message the model read in the conversation, oldest first.
    readHeard: async () => {
      const transcript = await owner.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

      invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

      return transcript.value
        .filter((entry) => entry.kind === 'call-ended' || entry.kind === 'input')
        .map((entry) => entry.text ?? 'forgotten');
    },
    readReminders: async () => {
      const listed = await owner.act('reminders.list', {});

      invariant(listed.kind === 'done', `the reminders read ended ${listed.kind}`);

      return listed.value;
    },
  };
}

export type ScriptHost = Awaited<ReturnType<typeof startScriptHost>>;

function logError(error: unknown): void {
  console.error(error);
}
