import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { EventLog } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createStoreStorage } from '@heynixie/files';
import { openInstallation } from '@heynixie/kernel';
import type {
  Clock,
  Feature,
  HostPlan,
  JsonValue,
  SubjectRef,
  UntypedCapability,
} from '@heynixie/kernel';
import { startManualHost } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { closeUnstartedSearch } from '../../start/close-unstarted-search.ts';
import { NIXIE_ROLES } from '../../start/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildStoryModel } from './build-story-model.ts';
import { JSON_VALUE, STORY_ROOT_KEY } from './constants.ts';
import type { ChangeFeatures, StoryNixie } from './types.ts';

interface StoredNixiePlan {
  readonly dataPath: string;
  readonly clock: Clock;

  // write runs the story. check rebuilds every projection from the log, and holds every send.
  readonly purpose: 'write' | 'check';
  readonly changeFeatures?: ChangeFeatures;

  // Gets each error that a commit hook threw, such as one from an index in memory.
  readonly onCommitHookError: (error: unknown) => void;
}

export type StoredNixie =
  | {
      readonly kind: 'started';
      readonly act: StoryNixie['act'];
      readonly actAs: StoryNixie['actAs'];
      readonly actOn: StoryNixie['actOn'];
      readonly runWorker: StoryNixie['runWorker'];
      readonly queueAnswers: StoryNixie['queueAnswers'];
      readonly upload: StoryNixie['upload'];

      // What is wrong with the answers queued so far, or null once each request took one.
      readonly findAnswersIssue: () => string | null;

      // A second log on the same store, which opens every event.
      readonly source: { readonly store: Store; readonly log: EventLog };
      readonly stop: () => Promise<void>;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

const expectedUpload = z.object({ file: z.string() });

// Starts the standard distribution on a store with the story's key, with a model that answers
// only what is queued, no network and no worker running. The caller stops it.
export async function startStoredNixie(plan: StoredNixiePlan): Promise<StoredNixie> {
  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: plan.onCommitHookError,
  });

  invariant(opened.kind === 'opened', () => `the store did not open: ${opened.kind}`);

  const store = opened.store;
  const keyRing = openLocalKeyRing(STORY_ROOT_KEY);

  if (plan.purpose === 'check') {
    await seedStaleProjections(store);
  }

  const installation = await openInstallation(store, {
    keyRing,
    clock: plan.clock,
    ids: systemIDs,
    roles: NIXIE_ROLES,
  });

  if (installation.kind === 'refused') {
    await store.close();

    return installation;
  }

  const scripted = buildScriptedProvider();
  const queued = { count: 0 };

  const nixie = buildTestNixie(installation.actors, {
    zone: 'UTC',
    clock: plan.clock,
    ids: systemIDs,
    fileStorage: createStoreStorage(store),
    model: buildStoryModel(scripted.provider),
  });

  const hostPlan: HostPlan<readonly Feature[]> = {
    ...nixie,
    features: plan.changeFeatures?.(nixie.features) ?? nixie.features,
  };

  const sends = plan.purpose === 'check' ? 'held' : 'running';

  const started = await startManualHost(installation, hostPlan, sends);

  if (started.kind === 'refused') {
    await closeUnstartedSearch(nixie.built.search);

    return started;
  }

  const host = started.host;

  await host.writePorts((wired) => nixie.built.assistant.openConversation(wired));

  const makeYours = (cause: readonly SubjectRef[]) =>
    host.capability(installation.actors.owner, nixie.capabilities.for('you'), {
      transport: 'http',
      inspection: true,
      cause,
    });

  const you = makeYours([]);

  return {
    kind: 'started',
    act: (operation, input) => runAct(you, operation, input),
    actAs: (caller, operation, input) =>
      runAct(
        host.capability(installation.actors[caller], nixie.capabilities.for(caller)),
        operation,
        input,
      ),
    actOn: (sessionID, operation, input) =>
      runAct(makeYours([{ type: SESSION_SUBJECT_TYPE, id: sessionID }]), operation, input),
    upload: async (file) => {
      const expected = await runAct(you, 'files.upload', {
        mediaType: file.mediaType,
        bytes: file.bytes.length,
      });

      const fileID = expectedUpload.parse(expected).file;

      const written = await nixie.built.files.web.writeUpload(fileID, file);

      if (written.kind !== 'stored') {
        throw new Error(`${file.name} was not stored: ${JSON.stringify(written)}`);
      }

      return fileID;
    },
    runWorker: async (name) => {
      await started.runWorker(name);
    },
    queueAnswers: (...answers) => {
      queued.count += answers.length;

      scripted.push(...answers);
    },
    findAnswersIssue: () =>
      scripted.requests.length === queued.count && scripted.countLeft() === 0
        ? null
        : `the model was asked ${scripted.requests.length} times and had ${queued.count} answers, of which ${scripted.countLeft()} are left`,
    source: {
      store,
      log: openEventLog({ keyRing, ids: systemIDs, projections: [], inMemory: [] }),
    },
    stop: async () => {
      const report = await host.stop({ graceMs: 0 });

      invariant(report.errors.length === 0, () => `a stop failed: ${JSON.stringify(report)}`);
    },
  };
}

// Returns what the action gave, and throws unless it is done.
async function runAct(
  capability: UntypedCapability,
  operation: string,
  input: JsonValue,
): Promise<JsonValue> {
  const result = await capability.actByName(operation, input);

  if (result.kind !== 'done') {
    throw new Error(`${operation} was not done: ${JSON.stringify(result)}`);
  }

  return JSON_VALUE.parse(result.value);
}
