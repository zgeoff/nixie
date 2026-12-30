import { defineFeature, done } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { agent } from '../service/agent.ts';
import type { ModelRequestEnd, ModelTurnEnd, SummaryTarget } from '../service/types.ts';
import type { GardenHooks, GardenOptions, GardenStart } from './types.ts';

export interface GardenParts {
  readonly options: GardenOptions;
  readonly hooks: GardenHooks;
  readonly dug: string[];
  readonly ordered: string[];
  readonly looks: { count: number };
  readonly facts: GardenStart;
  readonly turnEnds: ModelTurnEnd[];
  readonly requestEnds: ModelRequestEnd[];
}

const BED = z.object({ bed: z.string() });

interface GardenTables {
  readonly garden_log: { seq: number; line: string };
}

interface GardenScope {
  readonly name: 'garden';
  readonly tables: GardenTables;
  readonly subjects: 'garden.season' | 'garden.bed' | 'garden.gate';
}

interface GardenPost {
  readonly inboxIDs: readonly string[];
  readonly words: string;
  readonly author: { readonly kind: 'owner' } | { readonly kind: 'peer'; readonly inboxID: string };
}

// The garden's feature: it digs, plants, orders for and looks over beds, and keeps a line for each
// reply and each end of a turn.
export function buildGarden(parts: GardenParts) {
  const options = parts.options;
  const hooks = parts.hooks;
  const dug = parts.dug;
  const facts = parts.facts;
  const onRequestEnded = options.onRequestEnded;
  const renderCompaction = options.renderCompaction;
  const readAudience = options.readAudience;
  const readOtherAgents = options.readOtherAgents;

  const renderSystem = () =>
    [hooks.persona ?? facts.persona, facts.systemRest].filter((part) => part !== '').join('\n');

  const promptVersion = facts.promptVersion;

  const work = agent.modelThreads.use<GardenScope>({
    slots: options.slots ?? 1,
    ...(readAudience === undefined
      ? {}
      : {
          readAudience: (_wired, inboxID) =>
            Promise.resolve({
              membershipIDs: readAudience(inboxID),
              ...(readOtherAgents === undefined ? {} : { otherAgents: readOtherAgents() }),
            }),
        }),
    renderSystem: () => Promise.resolve(renderSystem()),
    ...(promptVersion === undefined
      ? {}
      : {
          readPrompt: () =>
            Promise.resolve({
              system: renderSystem(),
              versions: [
                { prompt: 'instructions', itemID: 'bed-guidance', version: promptVersion },
              ],
            }),
        }),
    readPersona: () => Promise.resolve(hooks.persona ?? facts.persona),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    ...(options.runsWhileHeld === undefined ? {} : { runsWhileHeld: options.runsWhileHeld }),
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: (_tx: unknown, threadID: string, summary: SummaryTarget) =>
            Promise.resolve(renderCompaction(threadID, summary.words)),
        }),
    onReplied: async (tx, reply) => {
      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: { line: `said: ${reply.text}` },
      });

      await hooks.replied?.();

      tx.afterCommit(() => options.onReply?.(reply));
    },
    onTurnEnded: async (tx, end) => {
      parts.turnEnds.push(end);

      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: {
          line: end.failure === null ? `turn ${end.outcome}` : `turn failed: ${end.failure.text}`,
        },
      });
    },
    onRequestEnded: (_tx, end) => {
      parts.requestEnds.push(end);

      return Promise.resolve(onRequestEnded?.(end) ?? 'go-on');
    },
  });

  // Work for the garden that a request reads with nothing behind it.
  const chore = threads.messages.type({ endsBatch: true, value: z.object({ text: z.string() }) });
  const messages = threads.messages.use({ chore });
  const questions = agent.asks.use<GardenScope>();

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: {
      season: { shortIDPrefix: 'sea', forget: 'plain' },
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      gate: { shortIDPrefix: 'gat', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-log',
        up: (db) =>
          db.schema
            .createTable('garden_log')
            .addColumn('seq', 'integer', (column) => column.primaryKey())
            .addColumn('line', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
    uses: { messages, questions, work },
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Dig the ${input.bed} bed`, fields: [] }),
    prepare: async (input, context) => {
      dug.push(input.bed);

      await hooks.digging?.(context.signal);

      return input.bed;
    },
    apply: (_tx, _input, bed) => Promise.resolve(done(`The ${bed} bed is dug.`)),
  });

  const plant = kit.operation({
    description: 'Plants a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Plant the ${input.bed} bed`, fields: [] }),
    apply: (_tx, input) => done(`The ${input.bed} bed is planted.`),
  });

  const order = kit.operation({
    description: 'Orders seeds for a bed.',
    input: BED,
    output: z.string(),
    impact: () => ({
      ...pickImpact(),
      contacts: ['https://seeds.garden.test'],
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Order seeds for the ${input.bed} bed`, fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: BED,
      retry: { kind: 'never' },
      waitMs: 0,
      attempt: (input) => {
        parts.ordered.push(input.bed);

        return Promise.resolve(input.bed);
      },
      record: (_tx, _intent, outcome) => {
        const answer =
          outcome.kind === 'done'
            ? done(`Seeds for the ${outcome.sent} bed are ordered.`)
            : undefined;

        return Promise.resolve(answer);
      },
    },
  });

  const look = kit.operation({
    description: 'Looks over the garden.',
    input: z.object({}),
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Look over the garden', fields: [] }),
    prepare: async (_input, context) => {
      await hooks.looking?.(context.signal);

      return null;
    },
    apply: () => {
      parts.looks.count += 1;

      return done(`The beans are up, on look ${String(parts.looks.count)}.`);
    },
  });

  const log = kit.projection({
    name: 'log',
    version: 1,
    kinds: ['garden.logged', 'garden.opened'],
    reset: async (db) => {
      await db.deleteFrom('garden_log').execute();
    },
    apply: async (db, event) => {
      if (event.kind === 'garden.opened') {
        return;
      }

      const logged = z.object({ line: z.string() }).parse(event.clear);

      await db.insertInto('garden_log').values({ seq: event.seq, line: logged.line }).execute();
    },
    forget: () => Promise.resolve(),
  });

  const feature = kit.feature({
    operations: {
      'garden.dig': dig,
      'garden.look': look,
      ...(facts.hasPlanting ? { 'garden.plant': plant } : {}),
      ...(options.hasOrdering === true ? { 'garden.order': order } : {}),
    },
    projections: [log],
  });

  const writePost = async (tx: WriteTx<GardenScope>, input: GardenPost) => {
    const post = tx.newSubject('garden.bed');
    const deliveries = [];

    for (const inboxID of input.inboxIDs) {
      const delivered = await messages.deliver(tx.wired, inboxID, 'text', {
        key: post.id,
        value: { text: input.words },
        wake: true,
        ...(input.author.kind === 'owner'
          ? {
              wakeChain: { kind: 'reset' },
              from: { action: { id: post.id, actor: { id: 'owner', label: 'you' }, cause: [] } },
            }
          : { wakeChain: { kind: 'peer', from: input.author.inboxID } }),
      });

      if (delivered.kind === 'accepted' && delivered.wakes && delivered.isRepeat !== true) {
        await work.interruptDraft(tx.wired, inboxID, post);
      }

      deliveries.push({ inboxID, delivered });
    }

    return { post, deliveries };
  };

  const writePlotStopped = async (tx: WriteTx<GardenScope>, inboxID: string) => {
    await tx.stopCause({ type: 'garden.season', id: inboxID });
    await work.stopTurn(tx.wired, inboxID);
  };

  return {
    feature,
    work,
    messages,
    questions,
    postTo: kit.port(writePost),
    stopPlot: kit.port(writePlotStopped),
  };
}

function pickImpact() {
  return {
    changesData: true,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };
}
