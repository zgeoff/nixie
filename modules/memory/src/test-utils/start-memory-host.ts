import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Actor, PolicyInput, Ruling, Service, SubjectRef } from '@heynixie/kernel';
import { capabilityAllExcept, startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import type { Encoder, SearchFailure } from '@heynixie/search';
import { SYSTEM_FLAG } from '@heynixie/versions';
import { buildAgentLookup } from '@heynixie/versions/test-utils';
import invariant from 'tiny-invariant';
import { buildMemoryItems } from '../items/build-memory-items.ts';
import type { StoredBody } from '../items/build-memory-items.ts';
import { memory } from '../memory.ts';
import { buildVersionOptions } from '../operations/writes/build-version-options.ts';
import type { IndexSettings } from '../types.ts';
import { buildLetters } from './build-letters.ts';
import { buildMessages } from './build-messages.ts';
import { buildWordIndex } from './build-word-index.ts';

const OWNER: Actor = { id: 'owner', label: 'Owner' };
const ASSISTANT: Actor = { id: 'assistant', label: 'Assistant' };

// A second agent, which starts with nothing of the assistant's.
const JUNIPER: Actor = { id: 'juniper', label: 'Juniper' };

const THREAD_REACH = [
  'memory.remember',
  'memory.edit',
  'memory.retire',
  'memory.restore',
  'memory.move-topic',
  'memory.undo',
  'memory.recall',
  'memory.list-unused',
  'memory.context',
] as const;

export interface MemoryHostOptions {
  readonly startMs?: number;
  readonly encoder?: Encoder | null;

  // the names a query leaves out, as the distribution passes search
  readonly excludedWords?: readonly string[];

  // a keyword score per word in place of the stand-in index's 5, to place a match beside a floor
  readonly wordScores?: Readonly<Record<string, number>>;
  readonly index?: IndexSettings;

  // whether only the owner's messages came in as the asking turn began. Left out: they did
  readonly probeOwnTurn?: () => boolean;

  // whether threads may write the assistant's notes about itself, or which. Left out: every thread may.
  readonly allowsOwnNotes?: boolean | ((threadID: string) => boolean);

  // memory gets no port that says which threads may write those notes
  readonly omitsOwnNotesPort?: true;

  // where the transcript of every thread opened
  readonly readOpenedSeq?: () => number;

  // the policy asks the owner before each change the assistant makes
  readonly asksBeforeAssistantChanges?: true;

  // the policy asks before every action that can't be undone, as no starter rule allows a forget
  readonly asksWhatCannotBeUndone?: true;

  // hears each input that the policy judges, with the effects it has, and allows it
  readonly onJudged?: (operation: string, input: unknown, effects: readonly string[]) => void;
}

// Starts memory on the real kernel over a test's own store, with search wired as the distribution
// wires it, and a letters feature whose letters an item can cite. The owner acts first; the
// assistant's changes give notices.
export async function startMemoryHost(options: MemoryHostOptions = {}) {
  const reported: SearchFailure[] = [];
  const first = buildMemoryFeatures(options, reported);

  const testHost = await startTestHost({
    features: first.features,
    services: first.services,
    actors: [OWNER, ASSISTANT, JUNIPER],
    startMs: options.startMs ?? 0,
    ...(options.asksBeforeAssistantChanges === true ? { policy: pickAssistantRuling } : {}),
    ...(options.asksWhatCannotBeUndone === true ? { policy: pickUndoRuling } : {}),
    ...(options.onJudged === undefined ? {} : { policy: makeHeardPolicy(options.onJudged) }),
  });

  const wrap = (host: typeof testHost, built: typeof first) => ({
    ...host,
    reported,
    owner: host.capability(),
    assistant: capabilityAllExcept(host.host, built, ASSISTANT, []),
    juniper: capabilityAllExcept(host.host, built, JUNIPER, []),
    writeSecret: (secret: string) => {
      built.secrets.add(secret);
    },

    // A retirement recorded before individual memory changes linked to their actions.
    seedUnlinkedRetirement: (itemID: string, threadID: string) =>
      host.write(built.memory, (tx) =>
        buildMemoryItems().retire(tx, { type: 'memory.item', id: itemID }, 1, {
          clear: { memory: { byOwner: false, threadID } },
        }),
      ),

    // An item with no gist.
    writeItemWithoutGist: (text: string, source: StoredBody['sources'][number]) =>
      host.write(built.memory, async (tx) => {
        const writer = { byOwner: true, threadID: null, model: null };

        const body = {
          text,
          gist: '',
          topic: 'Misc',
          triggers: [],
          subject: 'owner' as const,
          untilMs: null,
          sources: [source],
        };

        await buildMemoryItems().write(tx, body, {
          flags: [SYSTEM_FLAG],
          ...buildVersionOptions({
            body,
            provenance: 'untrusted',
            writer,
            wordsVersion: 1,
            editedVersion: 1,
            isApproved: false,
            maker: writer,
          }),
        });
      }),

    // The assistant at work on a thread, which its changes and reads then name. The threads that
    // started that one come after it.
    inThread: (...threadIDs: readonly string[]) =>
      host.host.capability(ASSISTANT, THREAD_REACH, {
        cause: threadIDs.map((id) => ({ type: 'threads.thread', id })),
      }),
    writeLetter: () =>
      host.write(built.letters, async (tx) => {
        const subject = tx.newSubject('letters.letter');

        await tx.append({ kind: 'letters.letter-sent', subject });

        return subject;
      }),

    // A message of the owner's, which an item can cite.
    writeMessage: () =>
      host.write(built.messages, async (tx) => {
        const subject = tx.newSubject('threads.message');

        await tx.append({ kind: 'threads.message-sent', subject });

        return subject;
      }),
    forgetLetter: (letter: SubjectRef) =>
      host
        .capability()
        .act('letters.forget', { letter: { type: 'letters.letter', id: letter.id } }),

    // What another feature reads of an item, for an actor.
    describeItem: (actor: 'owner' | 'assistant', itemID: string) =>
      host.host.readPorts((wired) =>
        built.ports.describeItem(
          wired,
          { actor: actor === 'owner' ? OWNER : ASSISTANT },
          { type: 'memory.item', id: itemID },
        ),
      ),
    readFoundItems: async (query: string, actor: 'owner' | 'assistant' | 'juniper' = 'owner') => {
      const encoded = await built.ports.itemSearch.encode(query);

      return host.host.readPorts((wired) =>
        built.ports.itemSearch.read(wired, { actor: { id: actor, label: actor } }, query, encoded),
      );
    },

    // The index as a session outside a thread's context opens with it.
    readIndexText: (canRecall = true, actor: 'owner' | 'assistant' | 'juniper' = 'assistant') =>
      host.host.readPorts((wired) => built.ports.readIndexText(wired, { id: actor }, canRecall)),

    // A card asks with no action, and an action may or may not recall memory.
    readGist: (
      reader: 'card' | 'may-recall' | 'may-not-recall',
      itemID: string,
      type: SubjectRef['type'] = 'memory.item',
    ) => {
      const mayUse = (name: string) => reader === 'may-recall' && name === 'memory.recall';
      const action = reader === 'card' ? null : { actor: ASSISTANT, mayUse };

      return host.host.readPorts((wired) =>
        built.ports.readGist(wired, action, { type, id: itemID }),
      );
    },
    readIsRetired: (reader: 'may-recall' | 'may-not-recall', itemID: string) => {
      const mayUse = (name: string) => reader === 'may-recall' && name === 'memory.recall';

      return host.host.readPorts((wired) =>
        built.ports.readIsRetired(
          wired,
          { actor: ASSISTANT, mayUse },
          { type: 'memory.item', id: itemID },
        ),
      );
    },
    readChangeIDs: async () => {
      const rows = await host.read(built.memory, (tx) =>
        tx.db.selectFrom('memory_item_changes').select('change_id').orderBy('seq').execute(),
      );

      return rows.map((row) => row.change_id);
    },

    // Damages the words of an item's version as the log keeps them, so they no longer open.
    damage: async (itemID: string) => {
      const row = await host.read(built.memory, (tx) =>
        tx.db
          .selectFrom('memory_item_items')
          .select('event_id')
          .where('item_id', '=', itemID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(host.store, row.event_id);
    },
    readStoreText: () => new TextDecoder().decode(host.store.readBytes()),
    approve: async (actionID: string) => {
      const owner = host.capability();

      const questions = await owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the open questions read');

      const question = questions.value.find((candidate) => candidate.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the held action has a question');

      return owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
  });

  const letter = await wrap(testHost, first).writeLetter();

  return {
    ...wrap(testHost, first),

    // What every new item needs, for a test that is about something else.
    labels: { gist: 'a note', topic: 'Misc', sourceIDs: [letter] },

    // A new process over the same store: fresh feature and search objects, so nothing in memory
    // survives but what replay rebuilds.
    restart: async () => {
      const built = buildMemoryFeatures(options, reported);

      const restarted = await testHost.restart(built.features, built.services);

      return wrap(restarted, built);
    },
  };
}

function buildMemoryFeatures(options: MemoryHostOptions, reported: SearchFailure[]) {
  const secrets = new Set<string>();

  const searching = search.create({
    openKeywordIndex: () => buildWordIndex(options.wordScores),
    encoder: options.encoder ?? null,
    ...(options.excludedWords === undefined ? {} : { excludedWords: options.excludedWords }),
    report: (failure) => {
      reported.push(failure);
    },
  });

  const { feature, ...ports } = memory({
    isOwner: (actor) => actor.id === OWNER.id,
    ownerName: 'Robin',
    agents: buildAgentLookup({
      userIDs: [OWNER.id],
      agentIDs: [ASSISTANT.id, JUNIPER.id],
    }),
    readAgentName: (_wired, agentID) => {
      const name = agentID === JUNIPER.id ? JUNIPER.label : ASSISTANT.label;

      return Promise.resolve(name);
    },
    scrubText: (text) =>
      [...secrets].reduce((left, secret) => left.replaceAll(secret, '[secret removed]'), text),
    ...(options.index === undefined ? {} : { index: options.index }),
    readThreadModel: () => Promise.resolve({ model: 'scripted-1' }),
    readTranscript: () => Promise.resolve({ openedSeq: options.readOpenedSeq?.() ?? 0 }),
    describeRecord: (_wired, _action, subject) => Promise.resolve(`the ${subject.type}`),

    // Every message a test sends is the owner's.
    probeOwnMessage: (_wired, _action, source) =>
      Promise.resolve(source.type === 'threads.message'),
    probeOwnTurn: () => Promise.resolve(options.probeOwnTurn?.() ?? true),
    ...(options.omitsOwnNotesPort === true
      ? {}
      : {
          readOwnNotesGrant: (_wired, threadID) => {
            const allows = options.allowsOwnNotes ?? true;
            const isGranted = typeof allows === 'function' ? allows(threadID) : allows;

            return Promise.resolve(isGranted);
          },
        }),
  });

  const letters = buildLetters();
  const messages = buildMessages();
  const threads: Service = { key: 'threads', owner: messages, start: () => ({}) };

  return {
    memory: feature,
    ports,
    secrets,
    letters,
    messages,
    features: [feature, letters] as const,
    services: [searching, threads] as const,
  };
}

function pickAssistantRuling(_wired: unknown, input: PolicyInput): Promise<Ruling> {
  const asks =
    input.actor.id === ASSISTANT.id && input.impact.changesData && input.check.kind === 'new';

  return Promise.resolve({
    kind: asks ? 'ask' : 'allow',
    reason: { text: 'test policy', credits: [] },
  });
}

function pickUndoRuling(_wired: unknown, input: PolicyInput): Promise<Ruling> {
  return Promise.resolve({
    kind: input.impact.undoable ? 'allow' : 'ask',
    reason: { text: "test policy: can't undo asks", credits: [] },
  });
}

function makeHeardPolicy(onJudged: NonNullable<MemoryHostOptions['onJudged']>) {
  return (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    onJudged(input.operation, input.input, input.effects);

    return Promise.resolve({ kind: 'allow', reason: { text: 'test policy', credits: [] } });
  };
}
