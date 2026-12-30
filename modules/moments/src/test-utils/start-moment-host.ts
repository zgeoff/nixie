import type { ThreadToolUse } from '@heynixie/agent';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import type { ActionResult, Actor, Policy, Projection, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import type { Encoder } from '@heynixie/search';
import { buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { findMessageType, threads } from '@heynixie/threads';
import type { OverLimit, RecordedMessage, Step } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import type { BenchScope } from '@heynixie/threads/test-utils';
import { buildAgentLookup } from '@heynixie/versions/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createMoments } from '../create-moments.ts';
import type { MomentOptions, MomentTables } from '../types.ts';
import { buildGarden } from './build-garden.ts';
import { parseFound, parseKept, parseMomentPage } from './parse-moment-page.ts';

const USER: Actor = { id: 'user', label: 'User' };
const ASSISTANT: Actor = { id: 'assistant', label: 'Assistant' };
const JUNIPER: Actor = { id: 'juniper', label: 'Juniper' };
const STRANGER: Actor = { id: 'stranger', label: 'Stranger' };

type StepWork = (step: Step<BenchScope>) => Promise<unknown>;

export interface MomentHostOptions {
  readonly omitToolSubject?: boolean;
  readonly startMs?: number;
  readonly resultsKeptMs?: number;

  // Reads what a text means. Left out, a search goes by words alone.
  readonly encoder?: Encoder;

  // The words of every plant, as the user reads them.
  readonly plantWords?: string;

  // Puts every plant out of Juniper's reach.
  readonly isPlantHiddenFromJuniper?: boolean;
}

export type StepResult = ActionResult | OverLimit;

const THREAD_OPERATIONS = [
  'moments.keep',
  'moments.edit',
  'moments.reflect',
  'moments.link',
  'moments.unlink',
  'moments.retire',
  'moments.restore',
  'moments.find',
  'moments.read',
  'moments.mark-system',
  'moments.forget',
];

interface KeepMore {
  readonly title?: string;
  readonly threadID?: string;
}

interface ReadMore {
  readonly after?: string;

  // The thread that reads, or you for the user. Left out, the conversation does.
  readonly reader?: string;
}

// Moments on the real kernel, threads and search. home is the conversation and plan is a task's
// thread, both run by the bench. What the agent would read back of a tool use comes from calls.
export async function startMomentHost(options: MomentHostOptions = {}) {
  const calls: { threadID: string; call: ThreadToolUse }[] = [];

  const models = new Map([
    ['home', { provider: 'brook', model: 'brook-large' }],
    ['plan', { provider: 'brook', model: 'brook-small' }],
  ]);

  const held: { operation: string | null } = { operation: null };

  const policy: Policy = (_wired, input) => {
    const isHeld = input.operation === held.operation && input.check.kind === 'new';
    const kind = isHeld ? 'ask' : 'allow';

    return Promise.resolve({ kind, reason: { text: 'the test policy', credits: [] } });
  };

  const readToolUses: MomentOptions['readToolUses'] = (_wired, query) => {
    const own = calls.filter((one) => one.threadID === query.threadID).map((one) => one.call);

    const found = own.filter((call) => {
      if ('actionID' in query && query.actionID !== undefined) {
        return call.actionID === query.actionID;
      }

      return 'fromSeq' in query && query.fromSeq !== undefined
        ? call.seq >= query.fromSeq && call.seq <= query.toSeq
        : false;
    });

    return Promise.resolve({ turn: null, calls: found.slice(0, query.limit) });
  };

  const createParts = () => {
    const queue: StepWork[] = [];

    const bench = buildBench({
      runStep: async (step) => {
        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));

        for (const work of queue.splice(0)) {
          await work(step);
        }
      },
    });

    const garden = buildGarden();

    const service = threads.create({
      actorID: ASSISTANT.id,
      userID: USER.id,
      operationsFor: () => ['garden.look', ...THREAD_OPERATIONS],
      isKindNamed: () => true,
      wakeLimit: { times: 100, tells: 'home' },
    });

    const moments = createMoments({
      conversationThreadID: 'home',
      threadActor: ASSISTANT,
      agents: buildAgentLookup({
        userIDs: [USER.id],
        originalID: ASSISTANT.id,
        otherIDs: [JUNIPER.id],
      }),
      linksTo: ['garden.plant'],
      ownerName: 'robin',

      // Stands for the feature that owns the plants. Every plant is a fern.
      linked: {
        describe: (_wired, action) => {
          const fern = { shortID: 'pla_fern', words: options.plantWords ?? 'A shady fern' };
          const described = action.actor.id === USER.id ? fern : null;

          return Promise.resolve(described);
        },
        cutResult: (use) => use.result,
        readIsHidden: (_wired, actor) =>
          Promise.resolve(options.isPlantHiddenFromJuniper === true && actor.id === JUNIPER.id),
        readResult: (_wired, _action, use) => Promise.resolve(use.result),
        search: {
          encode: () => Promise.resolve({ kind: 'none', reason: 'no-encoder' }),
          read: (_wired, _action, query) =>
            Promise.resolve([
              { subject: garden.toPlant('fern'), words: `A shady fern, found by ${query}` },
            ]),
        },
      },
      readRecord: service.readRecord,
      readToolUses,
      readThreadModel: (_wired, threadID) => Promise.resolve(models.get(threadID) ?? null),
      wordForUser: (_wired, message) => Promise.resolve(formatMessage(message)),
    });

    const searching = search.create({
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: options.encoder ?? null,
      report: () => {},
    });

    return {
      queue,
      bench,
      garden,
      moments,
      service,
      features: [moments.feature, bench.feature, garden.feature] as const,
      services: [service, searching] as const,
    };
  };

  const first = createParts();
  const feature = first.moments.feature;

  const projections =
    options.omitToolSubject === true
      ? feature.projections.map(withMissingSubject)
      : feature.projections;

  const started = await startTestHost({
    features: [{ ...feature, projections }, first.bench.feature, first.garden.feature] as const,
    services: first.services,
    actors: [USER, ASSISTANT, JUNIPER, STRANGER],
    policy,
    startMs: options.startMs ?? 0,
    ...(options.resultsKeptMs === undefined ? {} : { resultsKeptMs: options.resultsKeptMs }),
  });

  const current = { host: started, parts: first };

  await started.write(first.bench.feature, async (tx) => {
    await first.bench.work.open(tx.wired, { id: 'home', cause: [] });
    await first.bench.work.open(tx.wired, { id: 'plan', cause: [] });
  });

  let nudgeCount = 0;

  // Does the work in a step of the thread, as its runner would.
  const inStep = async <T>(
    threadID: string,
    work: (step: Step<BenchScope>) => Promise<T>,
  ): Promise<T> => {
    const outcome = Promise.withResolvers<T>();

    current.parts.queue.push(async (step) => {
      invariant(step.thread.id === threadID, 'the woken thread runs the step');

      const settled = await toSettledResult(work(step));

      if (settled.status === 'rejected') {
        outcome.reject(settled.reason);
      } else {
        outcome.resolve(settled.value);
      }
    });

    nudgeCount += 1;

    const key = String(nudgeCount);

    await current.host.write(current.parts.garden.feature, (tx) =>
      current.parts.garden.messages.deliver(tx.wired, threadID, 'nudge', {
        key: `nudge/${key}`,
        value: {},

        wake: true,
      }),
    );

    await current.host.runWorker('threads.bench-1');

    return outcome.promise;
  };

  const restart = async () => {
    current.parts = createParts();

    current.host = await current.host.restart(current.parts.features, current.parts.services);
  };

  const readRecord = (threadID: string): Promise<readonly RecordedMessage[]> =>
    current.host.read(current.parts.bench.feature, (tx) =>
      current.parts.service.readRecord(tx.wired, threadID, { limit: 200 }),
    );

  const readNewest = async (threadID: string): Promise<SubjectRef> => {
    const record = await readRecord(threadID);

    const newest = record.at(-1);

    invariant(newest !== undefined, 'the thread has a message');

    return { type: 'threads.message', id: newest.id };
  };

  let actCount = 0;

  const actAs = (threadID: string, operation: string, input: unknown): Promise<StepResult> => {
    actCount += 1;

    const key = `act-${String(actCount)}`;

    return inStep(threadID, (step) => step.act(key, operation, input));
  };

  // One page of a moment, tool uses included, as the thread or as the user reads it.
  const readPage = async (momentID: string, more: ReadMore = {}) => {
    const input = {
      momentID,
      include: 'all',
      ...(more.after === undefined ? {} : { after: more.after }),
    };

    const read =
      more.reader === 'you'
        ? await current.host.capability().actByName('moments.read', input)
        : await actAs(more.reader ?? 'home', 'moments.read', input);

    return parseMomentPage(read);
  };

  const writePlant = () =>
    current.host.write(current.parts.garden.feature, async (tx) => {
      const plant = tx.newSubject('garden.plant');

      await tx.append({ kind: 'garden.planted', subject: plant });

      return plant;
    });

  const readOpenQuestions = async () => {
    const questions = await current.host.capability().act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', 'the questions read');

    return questions.value;
  };

  return {
    clock: started.clock,
    host: () => current.host,
    you: (operation: string, input: unknown) =>
      current.host.capability().actByName(operation, input),
    actAs,
    asJuniper: (operation: string, input: unknown) =>
      current.host.host
        .capability(JUNIPER, [
          'moments.find',
          'moments.read',
          'moments.forget',
          'moments.mark-system',
          'moments.unlink',
          'moments.find-items',
        ])
        .actByName(operation, input),

    // Keeps one message of the plan's thread as Juniper's own moment.
    keepAsJuniper: (said: SubjectRef) =>
      current.host.host
        .capability(JUNIPER, ['moments.keep'], {
          cause: [{ type: 'threads.thread', id: 'plan' }],
        })
        .actByName('moments.keep', { first: said, last: said, title: 'Water' }),

    // Searches for an item to link as an actor that no agent stands for.
    findItemsAsStranger: () =>
      current.host.host
        .capability(STRANGER, ['moments.find-items'])
        .actByName('moments.find-items', { query: 'fern' }),

    // Keeps a stretch as the thread, and returns what it read back.
    keep: async (from: SubjectRef, to: SubjectRef, more: KeepMore = {}) => {
      const kept = await actAs(more.threadID ?? 'home', 'moments.keep', {
        first: from,
        last: to,
        title: more.title ?? 'Water',
      });

      return parseKept(kept);
    },

    read: readPage,

    // Every entry of a moment, page after page.
    readEntries: async (momentID: string) => {
      const start = await readPage(momentID);

      const entries = [...start.entries];
      let next = start.next;

      while (next !== null) {
        const page = await readPage(momentID, { after: next });

        entries.push(...page.entries);

        next = page.next;
      }

      return entries;
    },
    readRecord,
    readList: async (input: object) => {
      const found = await current.host.capability().actByName('moments.find', input);

      return parseFound(found);
    },

    seedLegacyKeepNotice: (momentID: string) =>
      current.host.write(current.parts.service.owner, async (tx) => {
        await tx.append({
          kind: 'threads.delivered',
          subject: tx.newSubject('threads.message'),
          clear: {
            threadID: 'home',
            type: 'moments.kept',
            sender: 'moments',
            keyDigest: 'legacy-moment-notice',
            from: { kind: 'feature', id: 'moments', actionID: null },
            wakes: false,
            wakesAtMs: 0,
            wakesInRow: 0,
            actionID: null,
            isHeld: false,
            isForUser: false,
          },
          payload: {
            type: 'moments.kept',
            value: { momentID, title: 'Water', taskName: 'Garden plan', keptThisWeek: 1 },
          },
        });
      }),

    // What the feature told the conversation, in words, or null for a message that was forgotten.
    readTold: async () => {
      const past = await inStep('home', (step) => step.readPast(null, 100));

      return past
        .filter((message) => message.type.startsWith('moments.'))
        .map((message) => formatMessage(message));
    },

    // Starts again with every table built from the log.
    rebuild: async () => {
      await seedStaleProjections(started.store);
      await restart();
    },

    // Each says something on the thread, and returns the message.
    post: async (words: string, threadID = 'home') => {
      await current.host.capability().act('garden.post', { threadID, words });

      return readNewest(threadID);
    },
    say: async (words: string, threadID = 'home') => {
      await inStep(threadID, (step) => step.commit((tx) => tx.say({ text: words })));

      return readNewest(threadID);
    },
    startFresh: async (threadID = 'home') => {
      await current.host.write(current.parts.garden.feature, (tx) =>
        current.parts.garden.messages.deliver(tx.wired, threadID, 'freshStart', {
          key: 'fresh',
          value: {},

          wake: false,
        }),
      );

      return readNewest(threadID);
    },
    report: async (words: string, threadID = 'home') => {
      await current.host.write(current.parts.garden.feature, (tx) =>
        current.parts.garden.messages.deliver(tx.wired, threadID, 'report', {
          key: words,
          value: { words },

          wake: false,
        }),
      );

      return readNewest(threadID);
    },

    // The thread looks at a bed. What it read back is the result unless the test says more.
    look: async (bed: string, threadID = 'home', more: Partial<ThreadToolUse> = {}) => {
      const result = await actAs(threadID, 'garden.look', { bed });

      invariant(result.kind === 'done', 'the look is done');

      const log = await current.host.readOpenedLog();

      const last = log.at(-1);

      invariant(last !== undefined, 'the log holds the look');

      calls.push({
        threadID,
        call: {
          seq: last.envelope.seq,
          turnID: 'turn-1',
          atMs: started.clock.now(),
          name: 'garden_look',
          actionID: result.actionID,
          outcome: 'done',
          input: JSON.stringify({ bed }),
          result: `${bed} is dry`,
          ...more,
        },
      });

      return { type: 'kernel.action', id: result.actionID } satisfies SubjectRef;
    },

    // Places several tool uses at different positions in one log entry.
    importUses: async (momentID: string, seq: number, positions: readonly number[]) => {
      await current.host.write(current.parts.moments.feature, async (tx) => {
        for (const position of positions) {
          await tx.append({
            kind: 'moments.tool-use-kept',
            subject: tx.newSubject('moments.tool-use'),
            clear: {
              momentID,
              seq,
              position,
              atMs: 0,
              actionID: null,
              name: `use ${position}`,
              outcome: 'done',
            },
            payload: { input: null, result: 'dry '.repeat(200) },
          });
        }
      });
    },

    plant: writePlant,
    readWeekLine: () =>
      current.host.read(current.parts.bench.feature, (tx) =>
        current.parts.moments.readWeekLine(tx.wired, ASSISTANT),
      ),

    // The moments linked to each item, as an action that may use only these operations reads them.
    readLinksTo: (items: readonly SubjectRef[], mayUse: readonly string[] = ['moments.read']) =>
      current.host.read(current.parts.bench.feature, (tx) =>
        current.parts.moments.readLinksTo(
          tx.wired,
          {
            actor: ASSISTANT,
            cause: [],
            onlyUses: [],
            mayUse: (operation) => mayUse.includes(operation),
          },
          items,
        ),
      ),

    // Damages the words of a moment as the log keeps them, so they no longer open.
    damage: async (momentID: string) => {
      const row = await current.host.read(current.parts.moments.feature, (tx) =>
        tx.db
          .selectFrom('moments_moment_items')
          .select('event_id')
          .where('item_id', '=', momentID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(current.host.store, row.event_id);
    },
    forgetModel: (threadID: string) => models.delete(threadID),

    // Another model takes the thread over from here on.
    changeModel: (threadID: string, model: string) => {
      models.set(threadID, { provider: 'brook', model });
    },

    // The thread, or you for the user, calls an operation that waits for the user, who is then asked.
    holdForUser: async (caller: string, operation: string, input: unknown) => {
      held.operation = operation;

      const asked =
        caller === 'you'
          ? await current.host.capability().actByName(operation, input)
          : await actAs(caller, operation, input);

      held.operation = null;

      invariant(asked.kind === 'asked', 'the policy holds the call');

      return asked.actionID;
    },
    readOpenQuestions,
    approve: async (actionID: string) => {
      const questions = await readOpenQuestions();

      const question = questions.find((one) => one.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the held call has a card');

      return current.host.capability().act('kernel.answer', {
        questionID: question.id,
        seenDescriptionVersion: question.description.version,
        choice: 'approve',
      });
    },
  };
}

// A message as its type words it, which stands for the words of the user's page.
function formatMessage(message: Parameters<MomentOptions['wordForUser']>[1]): string | null {
  const value = message.value;

  return value === null ? null : (findMessageType(message)?.formatWords?.(value) ?? null);
}

// Simulate a row from before the projection recorded the tool subject. Restart uses the current writer.
function withMissingSubject(projection: Projection<MomentTables>): Projection<MomentTables> {
  return {
    ...projection,
    apply: async (db, event) => {
      await projection.apply(db, event);

      if (event.kind === 'moments.tool-use-kept') {
        await seedMissingSubject(db, event.eventID);
      }
    },
  };
}

async function seedMissingSubject(
  db: Parameters<Projection<MomentTables>['apply']>[0],
  eventID: string,
): Promise<void> {
  await db
    .updateTable('moments_tool_uses')
    .set({ subject_id: null })
    .where('event_id', '=', eventID)
    .execute();
}
