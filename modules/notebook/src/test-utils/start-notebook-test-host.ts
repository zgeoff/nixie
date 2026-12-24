import { EVENTS_OWNER } from '@heynixie/events';
import {
  seedDamagedClear,
  seedDamagedPayload,
  seedStaleProjections,
} from '@heynixie/events/test-utils';
import type {
  Actor,
  InputOf,
  OperationsOf,
  OutputOf,
  Policy,
  QuestionID,
  ResultOf,
} from '@heynixie/kernel';
import { capabilityAllExcept, startTestHost } from '@heynixie/kernel/test-utils';
import type { TestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { notebook } from '../notebook.ts';
import type { NotebookFeature } from '../notebook.ts';

type Ops = OperationsOf<[NotebookFeature]>;

type NotebookOperation = keyof Ops & `notebook.${string}`;

export interface NotebookTestHostOptions {
  readonly startMs: number;
}

export interface HistoryEvent {
  readonly eventID: string;
  readonly kind: string;
  readonly subjectID: string;
  readonly isErased: boolean;
}

export interface HeldQuestion {
  readonly questionID: QuestionID;
  readonly seenDescriptionVersion: string;
}

const OWNER: Actor = { id: 'owner-actor', label: 'Owner' };
const ASSISTANT: Actor = { id: 'assistant-actor', label: 'Assistant' };

// The notebook alone on the real kernel over a test's own store, with an owner and an assistant and
// a policy that allows every call but one a test holds for the owner, so each test sees only what
// the notebook itself decides.
export async function startNotebookTestHost(options: NotebookTestHostOptions) {
  let feature = notebook({ assistantActorID: ASSISTANT.id });
  let heldOperation: string | null = null;
  const judged: { readonly operation: string; readonly undoable: boolean }[] = [];

  const policy: Policy = (_wired, input) => {
    judged.push({ operation: input.operation, undoable: input.impact.undoable });

    return Promise.resolve({
      kind: input.operation === heldOperation && input.check.kind === 'new' ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });
  };

  let testHost: TestHost<Ops> = await startTestHost({
    features: [feature],
    actors: [OWNER, ASSISTANT],
    policy,
    startMs: options.startMs,
  });

  const owner = () => capabilityAllExcept(testHost.host, { features: [feature] }, OWNER, []);

  const assistant = () =>
    capabilityAllExcept(testHost.host, { features: [feature] }, ASSISTANT, []);

  const store = testHost.store;

  const readHistory = async (): Promise<HistoryEvent[]> => {
    const rows = await store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select(['event_id', 'kind', 'subject_id', 'erased'])
        .orderBy('seq')
        .execute(),
    );

    return rows.map((row) => ({
      eventID: row.event_id,
      kind: row.kind,
      subjectID: row.subject_id,
      isErased: row.erased === 1,
    }));
  };

  return {
    actors: { owner: OWNER, assistant: ASSISTANT },
    clock: testHost.clock,
    owner,
    assistant,

    // Calls an operation and returns its output, or throws when the kernel did not run it.
    asOwner: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readDone(owner().act(name, input), name),
    asAssistant: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readDone(assistant().act(name, input), name),

    // Calls an operation and returns its refusal, or throws when it ended any other way.
    asOwnerRefused: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readRefused(owner().act(name, input), name),
    asAssistantRefused: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readRefused(assistant().act(name, input), name),

    readHistory,

    // How many cards wait for the owner.
    countOpenCards: async () => {
      const questions = await owner().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value.length;
    },

    // What each call that waited came to, as whoever asked for it hears.
    readLateResults: async () => {
      await testHost.runWorker('kernel.due');

      return testHost.notices.map((notice) => notice.result);
    },

    // The operation of each call the policy judged, and whether its change can be undone.
    readJudged: () => [...judged],

    // Has the assistant call an operation that the policy holds, and returns the owner's question
    // with the version of the card the owner was shown.
    holdForOwner: async <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) => {
      heldOperation = name;

      const asked = await assistant().act(name, input);

      heldOperation = null;

      invariant(asked.kind === 'asked', `the policy holds ${name}, got ${asked.kind}`);

      const questions = await owner().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const question = questions.value.find((candidate) => candidate.actionID === asked.actionID);

      invariant(question?.description.kind === 'drawn', 'the held call has a card');

      return { questionID: question.id, seenDescriptionVersion: question.description.version };
    },
    approveAsOwner: (held: HeldQuestion) =>
      owner().act('kernel.answer', {
        questionID: held.questionID,
        seenDescriptionVersion: held.seenDescriptionVersion,
        choice: 'approve',
      }),

    // Only the notebook's own events, without the kernel's records of each action.
    readNotebookEvents: async (): Promise<HistoryEvent[]> => {
      const history = await readHistory();

      return history.filter((event) => event.kind.startsWith('notebook.'));
    },

    // The card a held call shows the owner, drawn from the store as it stands.
    describeWrite: (input: InputOf<Ops['notebook.write']>) =>
      testHost.read(feature, (tx) =>
        Promise.resolve(feature.operations['notebook.write'].describe(input, tx)),
      ),
    describeEdit: (input: InputOf<Ops['notebook.edit']>) =>
      testHost.read(feature, (tx) =>
        Promise.resolve(feature.operations['notebook.edit'].describe(input, tx)),
      ),
    describeLink: (input: InputOf<Ops['notebook.link']>) =>
      testHost.read(feature, (tx) =>
        Promise.resolve(feature.operations['notebook.link'].describe(input, tx)),
      ),
    describeRetire: (input: InputOf<Ops['notebook.retire']>) =>
      testHost.read(feature, (tx) =>
        Promise.resolve(feature.operations['notebook.retire'].describe(input, tx)),
      ),
    describeForget: (input: InputOf<Ops['notebook.forget']>) =>
      testHost.read(feature, (tx) =>
        Promise.resolve(feature.operations['notebook.forget'].describe(input, tx)),
      ),

    // Every byte of the store, as text, so a test can look for words the store must not keep.
    readStoreText: () => new TextDecoder('latin1').decode(store.readBytes()),

    recordStatements: () => store.recordStatements(),

    // Flips one bit of an event's sealed payload, as damage on disk would.
    damagePayload: (eventID: string) => seedDamagedPayload(store, eventID),

    // Cuts an event's clear fields short, as damage on disk would.
    damageClear: (eventID: string) => seedDamagedClear(store, eventID),

    // Starts the host again on the same store with every projection due for a rebuild from the log.
    rebuild: async () => {
      await seedStaleProjections(store);

      feature = notebook({ assistantActorID: ASSISTANT.id });

      testHost = await testHost.restart([feature]);
    },
  };
}

async function readDone<Name extends NotebookOperation>(
  acted: Promise<ResultOf<Ops[Name]>>,
  name: Name,
): Promise<OutputOf<Ops[Name]>> {
  const result = await acted;

  if (result.kind !== 'done') {
    throw new Error(`${name} ended ${JSON.stringify(result)}`);
  }

  return result.value;
}

async function readRefused(acted: Promise<{ readonly kind: string }>, name: string) {
  const result = await acted;

  if (!('refusal' in result)) {
    throw new Error(`${name} ended ${JSON.stringify(result)}`);
  }

  return result.refusal;
}
