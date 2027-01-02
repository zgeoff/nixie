import {
  seedDamagedClear,
  seedDamagedPayload,
  seedStaleProjections,
} from '@heynixie/events/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { ActionOrigin, Actor, OperationsOf, Policy, SubjectRef } from '@heynixie/kernel';
import { listAllReach, startTestHost } from '@heynixie/kernel/test-utils';
import type { InputOf, OutputOf, ResultOf, TestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import type { SearchFailure } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { buildAgentLookup } from '@heynixie/versions/test-utils';
import invariant from 'tiny-invariant';
import { readWalk } from '../links/read-walk.ts';
import type { WalkRequest } from '../links/read-walk.ts';
import { notebook } from '../notebook.ts';
import type { NotebookFeature } from '../notebook.ts';
import { buildLetters } from './build-letters.ts';

type Ops = OperationsOf<[NotebookFeature]>;

type NotebookOperation = keyof Ops & `notebook.${string}`;

export interface NotebookTestHostOptions {
  readonly startMs?: number;
  readonly noteChars?: number;

  // Search skips an event that a test damaged and reports it, which fails the test without this.
  readonly hasDamage?: true;

  // words that share a number mean the same; without it, search has no meaning
  readonly meanings?: Readonly<Record<string, number>>;
  readonly failingWord?: string;
}

export interface LetterRef {
  readonly id: string;
}

const OWNER: Actor = { id: 'owner', label: 'Owner' };
const OWNER_NAME = 'robin';
const ASSISTANT: Actor = { id: 'assistant', label: 'Assistant' };
const JUNIPER: Actor = { id: 'juniper', label: 'Juniper' };
const STRANGER: Actor = { id: 'stranger', label: 'Stranger' };
const START_MS = Date.parse('2031-05-02T08:00:00.000Z');
const HOME = { type: 'threads.thread', id: 'home' };

// The notebook on the real kernel, with search, a thread that the assistant works on, and a letters
// feature whose letters a note can link to. The policy allows every call but one a test holds.
export async function startNotebookTestHost(options: NotebookTestHostOptions = {}) {
  const kernelPorts = createKernelPorts();
  const failures: SearchFailure[] = [];

  const held = new Set<string>();
  const hiddenLetters = new Set<string>();
  const secrets = new Set<string>();

  const createParts = () => {
    const bench = buildBench({});

    const threading = threads.create({
      capability: kernelPorts.capability,
      worker: ASSISTANT.id,
      isUserMessage: (id) => id === OWNER.id,
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    const meanings = options.meanings;
    const failingWord = options.failingWord;

    const encoder =
      meanings === undefined
        ? null
        : {
            id: 'test-encoder',
            open: () =>
              Promise.resolve(
                buildFakeEncoderSession({
                  meanings,
                  ...(failingWord === undefined ? {} : { failingWord }),
                }),
              ),
          };

    const searching = search.create({
      openKeywordIndex: () => buildFakeKeywordIndex(),
      encoder,
      excludedWords: [OWNER_NAME],
      report: (failure) => {
        failures.push(failure);
      },
    });

    const notes = notebook({
      isOwner: (actor) => actor.id === OWNER.id,
      agents: buildAgentLookup({
        userIDs: [OWNER.id],
        agentIDs: [ASSISTANT.id, JUNIPER.id],
      }),
      scrubText: (text) =>
        [...secrets].reduce((left, secret) => left.replaceAll(secret, '[secret removed]'), text),
      readIsHidden: (_wired, actor, subject) =>
        Promise.resolve(actor.id === ASSISTANT.id && hiddenLetters.has(subject.id)),
      describeRecord: (_wired, action, subject) => {
        const recordName =
          subject.type === 'letters.letter' && action?.mayUse('letters.forget') !== true
            ? null
            : `the ${subject.type}`;

        return Promise.resolve(recordName);
      },
      readIsRetired: () => Promise.resolve(false),
      readShortID: (wired, subject): Promise<string | null> =>
        testHost.host.shortIDs.readShortID(subject, wired),
      readThreadModel: () => Promise.resolve({ model: 'garden-model' }),
      readZone: () => Promise.resolve('Australia/Sydney'),
      linksTo: { memory: ['letters.letter'], moment: [], event: ['threads.message'] },
      noteChars: options.noteChars ?? 50_000,
    });

    const letters = buildLetters();

    return {
      notes,
      bench,
      letters,
      features: [notes.feature, letters, bench.feature] as const,
      services: [searching, threading] as const,
    };
  };

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: held.has(input.operation) && input.check.kind === 'new' ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });

  let parts = createParts();

  let testHost: TestHost<OperationsOf<typeof parts.features, typeof parts.services>> =
    await startTestHost({
      ports: kernelPorts,
      features: parts.features,
      services: parts.services,
      actors: [OWNER, ASSISTANT, JUNIPER, STRANGER],
      policy,
      startMs: options.startMs ?? START_MS,
      ...(options.hasDamage === true ? { onCommitHookError: () => {} } : {}),
    });

  await testHost.host.writePorts((wired) =>
    parts.bench.work.open(wired, { id: HOME.id, cause: [] }),
  );

  const owner = () => testHost.capability();

  const assistant = () =>
    testHost.host.capability(ASSISTANT, listAllReach<Ops>(parts, []), { cause: [HOME] });

  const juniper = () =>
    testHost.host.capability(JUNIPER, listAllReach<Ops>(parts, []), { cause: [HOME] });

  const writePort = <T>(work: Parameters<typeof testHost.host.readPorts<T>>[0]) =>
    testHost.host.readPorts(work);

  const readEventIDs = async (kind: string, subjectID: string): Promise<string[]> => {
    const log = await testHost.readOpenedLog();

    return log
      .map((event) => event.envelope)
      .filter((event) => event.kind === kind && event.subject.id === subjectID)
      .map((event) => event.eventID);
  };

  const readLastVersionEvent = async (noteID: string): Promise<string> => {
    const row = await testHost.read(parts.notes.feature, (tx) =>
      tx.db
        .selectFrom('notebook_note_items')
        .select('event_id')
        .where('item_id', '=', noteID)
        .executeTakeFirstOrThrow(),
    );

    return row.event_id;
  };

  const restart = async (): Promise<void> => {
    parts = createParts();

    testHost = await testHost.restart(parts.features, parts.services);
  };

  return {
    clock: testHost.clock,
    writeSecret: (secret: string) => {
      secrets.add(secret);
    },
    failures,
    owner,
    assistant,
    juniper,
    asJuniper: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readDone(juniper().act(name, input), name),
    asJuniperRefused: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      readRefused(juniper().act(name, input), name),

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

    writeLetter: () =>
      testHost.write(parts.letters, async (tx) => {
        const subject = tx.newSubject('letters.letter');

        await tx.append({ kind: 'letters.letter-sent', subject });

        return subject;
      }),

    // The ID that the assistant reads for a record.
    readShortID: async (subject: SubjectRef) => {
      const shortID = await testHost.host.shortIDs.readShortID(subject);

      invariant(shortID !== null, `${subject.type} has a short ID`);

      return shortID;
    },

    // Puts a letter out of the assistant's reach.
    hideLetter: (letter: LetterRef) => {
      hiddenLetters.add(letter.id);
    },

    // Calls a notebook operation as an actor that no agent stands for.
    asStranger: <Name extends NotebookOperation>(name: Name, input: InputOf<Ops[Name]>) =>
      testHost.host
        .capability(STRANGER, listAllReach<Ops>(parts, []), { cause: [HOME] })
        .act(name, input),
    assistantForgetsSubject: (subject: SubjectRef) =>
      testHost.host
        .capability(ASSISTANT, ['kernel.forget'], { cause: [HOME] })
        .act('kernel.forget', { subject }),
    forgetLetter: (letter: LetterRef) =>
      owner().actByName('letters.forget', { letter: { type: 'letters.letter', id: letter.id } }),

    // How many versions, links and other events of the notebook the log holds.
    countNotebookEvents: async () => {
      const log = await testHost.readOpenedLog();

      return log.filter((event) => event.envelope.kind.startsWith('notebook.')).length;
    },

    // The words of each message on the assistant's thread, as the log keeps them.
    readThreadPayloads: async () => {
      const log = await testHost.readOpenedLog();

      return log
        .filter((event) => event.envelope.kind.startsWith('threads.'))
        .flatMap((event) => event.texts);
    },

    // Every sealed part of the log, opened, as text.
    readOpenedText: async () => {
      const log = await testHost.readOpenedLog();

      return JSON.stringify(log);
    },

    hold: (operation: NotebookOperation) => {
      held.add(operation);
    },
    release: (operation: NotebookOperation) => {
      held.delete(operation);
    },
    readOpenQuestions: async () => {
      const questions = await owner().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value;
    },
    approve: async () => {
      const questions = await owner().act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'a call waits on a card');

      return owner().act('kernel.answer', {
        questionID: question.id,
        seenDescriptionVersion: question.description.version,
        choice: 'approve',
      });
    },

    readLinksTo: (actor: 'owner' | 'assistant', ids: readonly string[], type: string) =>
      writePort((wired) => {
        const reader = actor === 'owner' ? OWNER : ASSISTANT;

        return parts.notes.readLinksTo(
          wired,
          buildOrigin(reader),
          ids.map((id) => ({ type, id })),
        );
      }),
    countLinksTo: (ids: readonly string[], type: string) =>
      writePort((wired) =>
        parts.notes.countLinksTo(
          wired,
          buildOrigin(ASSISTANT),
          ids.map((id) => ({ type, id })),
        ),
      ),
    readText: (actor: 'owner' | 'assistant', noteID: string) =>
      writePort((wired) => {
        const reader = actor === 'owner' ? OWNER : ASSISTANT;

        return parts.notes.readText(wired, buildOrigin(reader), noteID);
      }),

    // Follows links with a limit of the test's own, which the operation doesn't take.
    walkLinks: (request: WalkRequest) =>
      testHost.read(parts.notes.feature, (tx) => readWalk(tx, request)),

    testHost: () => testHost,
    notebookFeature: () => parts.notes.feature,
    retireDue: () => testHost.runWorker('notebook.retire-due'),

    // The first round opens the encoder, and the next one encodes what waits.
    indexAll: async () => {
      await testHost.runWorker('search.notebook-encode-search');
      await testHost.runWorker('search.notebook-encode-search');
    },
    recordStatements: () => testHost.store.recordStatements(),
    readStoreText: () => new TextDecoder('latin1').decode(testHost.store.readBytes()),

    // Damages the current version of a note, as damage on disk would.
    damageNote: async (noteID: string) => {
      const eventID = await readLastVersionEvent(noteID);

      await seedDamagedPayload(testHost.store, eventID);
    },
    damageLinkReason: async (noteID: string) => {
      const [event = 'missing'] = await readEventIDs('notebook.linked', noteID);

      await seedDamagedPayload(testHost.store, event);
    },
    damageVersionClear: async (noteID: string) => {
      const eventID = await readLastVersionEvent(noteID);

      await seedDamagedClear(testHost.store, eventID);
    },
    restart,

    // Starts again with every projection due for a rebuild from the log.
    rebuild: async () => {
      await seedStaleProjections(testHost.store);
      await restart();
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

function buildOrigin(actor: Actor): ActionOrigin {
  return { actor, cause: [], onlyUses: [], mayUse: (operation) => operation === 'notebook.read' };
}
