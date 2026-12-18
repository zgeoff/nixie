import { expect, test } from 'bun:test';
import type { JsonObject, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { CompiledQuery } from 'kysely';
import { LOOP_KINDS, LOOP_THREAD_TYPE } from '../constants.ts';
import { modelLoop } from '../model-loop.ts';
import { NO_PICTURES } from '../pictures/add-pictures.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import { buildScriptedSurface } from '../test-utils/build-scripted-surface.ts';
import { createLeadingTestIDs } from '../test-utils/create-leading-test-ids.ts';
import { createStubChat } from '../test-utils/create-stub-chat.ts';
import type { LoopSettings } from '../types.ts';
import { buildModelRequest } from './build-model-request.ts';
import { readRequestPayloads } from './read-model-request.ts';
import { MODEL_WORDED_KINDS, readPayloads } from './read-payloads.ts';

type LoopKind = (typeof LOOP_KINDS)[keyof typeof LOOP_KINDS];

type Seeder = Awaited<ReturnType<typeof setupTest>>['seed'];

async function setupTest(settings: Partial<LoopSettings> = {}) {
  const scripted = buildScriptedProvider();
  const chat = createStubChat([{ threadID: 'chat' }]);

  const loop = modelLoop({
    provider: scripted.provider,
    threads: chat.threads,
    tools: buildScriptedSurface([]).tools,
    system: 'You are a helpful assistant.',
    zone: 'UTC',
    ownerName: 'Robin',
    settings,
  });

  const host = await startTestHost({
    features: [chat.feature, loop.feature],
    ids: createLeadingTestIDs(),
  });

  chat.bind({
    capability: host.capability(),
    read: (work) => host.read(chat.feature, work),
    write: (work) => host.write(chat.feature, work),
  });

  const append = (
    kind: LoopKind,
    clear: JsonObject,
    payload: JsonObject = {},
    references: readonly { readonly role: string; readonly target: SubjectRef }[] = [],
  ) =>
    host.write(loop.feature, (tx) =>
      tx.append({
        kind,
        subject: { type: LOOP_THREAD_TYPE, id: 'chat' },
        clear,
        payload,
        references,
      }),
    );

  const appendInput = async (turnID: string, messageID: string, text: string) => {
    const source = { type: 'chat.message', id: messageID };

    await append(
      LOOP_KINDS.input,
      { turnID, messageID, source, sentAtMs: 1 },
      { text, from: 'owner' },
      [{ role: 'copies', target: source }],
    );
  };

  const appendAnswer = async (
    turnID: string,
    stop: string,
    text: string,
    callIDs: readonly string[] = [],
  ) => {
    const calls = callIDs.map((id) => ({ id, name: 'shelf_list' }));

    await append(
      LOOP_KINDS.message,
      {
        turnID,
        requestID: `request-${turnID}`,
        stop,

        // As the loop writes it: only an answer that stopped to call lists its calls.
        calls: stop === 'calls' ? calls : [],
      },
      {
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text },
            ...callIDs.map((id) => ({ type: 'call', id, name: 'shelf_list', input: {} })),
          ],
          source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
        },
      },
    );

    for (const callID of callIDs) {
      await append(LOOP_KINDS.callInput, { turnID, callID }, { input: { shelf: callID } });
    }
  };

  const seed = {
    // Finished turns, each the owner's message and the answer to it. The texts of every turn have
    // one length, so each takes the same share of the recent budget.
    turns: async (first: number, last: number) => {
      for (let turn = first; turn <= last; turn += 1) {
        const row = String(turn).padStart(3, '0');
        const turnID = `turn-${row}`;

        await appendInput(turnID, `message-${row}`, `How deep does row ${row} go?`);
        await appendAnswer(turnID, 'end', `Sow row ${row} two fingers deep.`);
        await append(LOOP_KINDS.turnEnded, { turnID, outcome: 'finished' });
      }
    },

    // The start of a turn: the owner's message, its context and a heads-up.
    openTurn: async (turnID: string) => {
      await appendInput(turnID, `message-${turnID}`, `What sits on the shelf of ${turnID}?`);

      await append(
        LOOP_KINDS.context,
        { turnID, sources: [], marks: [] },
        { blocks: [{ title: 'Shelves', text: `The shelf of ${turnID} is oak.` }] },
      );

      await append(LOOP_KINDS.headsUp, { turnID, tokensLeft: 10 }, { text: 'Space runs low.' });
    },

    // An answer that stopped for one call, with the call's input and result.
    callRound: async (turnID: string, callID: string) => {
      await appendAnswer(turnID, 'calls', 'Let me look.', [callID]);

      await append(
        LOOP_KINDS.callEnded,
        { turnID, callID, outcome: 'done' },
        { text: `Shelf ${callID} holds jam.`, isError: false },
      );
    },

    // An answer that the output cap cut while it wrote a call.
    cappedAnswer: (turnID: string, callID: string) =>
      appendAnswer(turnID, 'output_cap', 'Let me look', [callID]),
    turnEnd: (turnID: string) => append(LOOP_KINDS.turnEnded, { turnID, outcome: 'finished' }),
    summary: (turnID: string | null, summary: string) =>
      append(LOOP_KINDS.compacted, { turnID, requestID: null }, { summary }),
    renewal: () =>
      append(
        LOOP_KINDS.renewed,
        { reason: 'forget', afterMessageID: null, sources: [] },
        { messages: [{ from: 'owner', atMs: 1, text: 'Is the jam ripe?' }] },
      ),

    // A woken turn that ended silently, which the model never sees again.
    quietTurn: async (turnID: string) => {
      await append(LOOP_KINDS.input, { turnID, wake: true, key: turnID }, { text: 'The clock.' });
      await appendAnswer(turnID, 'calls', '', [`call-${turnID}`]);

      await append(LOOP_KINDS.turnEnded, {
        turnID,
        outcome: 'finished',
        silent: true,
        omitted: true,
      });
    },

    // A finished turn whose message the owner forgot.
    forgottenTurn: async (turnID: string) => {
      const messageID = await chat.say('chat', 'The spare key is under the pot.');

      await appendInput(turnID, messageID, 'The spare key is under the pot.');
      await appendAnswer(turnID, 'end', 'Noted.');
      await append(LOOP_KINDS.turnEnded, { turnID, outcome: 'finished' });

      await host.write(chat.feature, (tx) => tx.forget({ type: 'chat.message', id: messageID }));
    },
  };

  return {
    seed,
    requests: scripted.requests,
    script: scripted.push,
    say: (text: string) => chat.say('chat', text),
    runWork: () => host.runWorker('agent.thread-chat'),
    recordStatements: () => host.store.recordStatements(),

    // Opening a payload reads its wrapped key, so each key asked for is one payload opened.
    countPayloadsOpened: (statements: readonly CompiledQuery[]) =>
      statements
        .filter((statement) => /^select .* from "events_keys"/u.test(statement.sql))
        .reduce((total, statement) => total + statement.parameters.length, 0),

    // The thread's next request as the loop builds it, and as it is with every payload opened.
    readRequests: (recentTokens: number) =>
      host.read(loop.feature, async (tx) => {
        const records = await readThreadRecords(tx, 'chat');

        const plan = {
          threadID: 'chat',
          system: 'You are a helpful assistant.',
          tools: [],
          settings: { recentTokens },
          zone: 'UTC',
          ownerName: 'Robin',
          pictures: NO_PICTURES,
        };

        const picked = await readRequestPayloads(tx, records, plan);
        const all = await readPayloads(tx, records, MODEL_WORDED_KINDS);

        return {
          built: buildModelRequest(records, picked, plan),
          full: buildModelRequest(records, all, plan),
          pickedCount: picked.size,
          allCount: all.size,
        };
      }),
  };
}

test('it answers a message in as many statements after a long history as after a short one', async () => {
  const short = await setupTest();
  const long = await setupTest();

  short.script({ text: 'Water it at dusk.' });
  long.script({ text: 'Water it at dusk.' });

  await short.seed.turns(1, 5);
  await long.seed.turns(1, 150);
  await short.say('When do I water it?');
  await long.say('When do I water it?');

  const shortStatements = short.recordStatements();
  const longStatements = long.recordStatements();

  await short.runWork();
  await long.runWork();

  expect(short.requests[0]?.messages).toHaveLength(11);
  expect(long.requests[0]?.messages).toHaveLength(301);
  expect(longStatements).toHaveLength(shortStatements.length);
});

test('it opens as many payloads after a compaction however many records came before it', async () => {
  const short = await setupTest({ recentTokens: 200 });
  const long = await setupTest({ recentTokens: 200 });

  short.script({ text: 'Water it at dusk.' });
  long.script({ text: 'Water it at dusk.' });

  await short.seed.turns(1, 40);
  await short.seed.summary(null, 'Robin asked how deep each row goes.');
  await long.seed.turns(1, 150);
  await long.seed.summary(null, 'Robin asked how deep each row goes.');
  await short.say('When do I water it?');
  await long.say('When do I water it?');

  const shortStatements = short.recordStatements();
  const longStatements = long.recordStatements();

  await short.runWork();
  await long.runWork();

  expect(long.requests[0]?.messages).toHaveLength(short.requests[0]?.messages.length ?? 0);
  expect(long.countPayloadsOpened(longStatements)).toBe(short.countPayloadsOpened(shortStatements));
});

test.each([
  {
    history: 'with no compaction or renewal',
    recentTokens: 20_000,
    messageCount: 13,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 2);
      await seed.openTurn('t-a');
      await seed.callRound('t-a', 'c-1');
      await seed.cappedAnswer('t-a', 'c-2');
      await seed.turnEnd('t-a');
      await seed.openTurn('t-b');
    },
  },
  {
    history: 'compacted inside a turn',
    recentTokens: 20_000,
    messageCount: 11,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 2);
      await seed.openTurn('t-a');
      await seed.callRound('t-a', 'c-1');
      await seed.summary('t-a', 'Robin asked about rows.');
      await seed.callRound('t-a', 'c-2');
      await seed.cappedAnswer('t-a', 'c-3');
    },
  },
  {
    history: 'compacted twice',
    recentTokens: 20_000,
    messageCount: 10,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 2);
      await seed.summary(null, 'Robin asked about rows.');
      await seed.turns(3, 3);
      await seed.openTurn('t-a');
      await seed.callRound('t-a', 'c-1');
      await seed.summary('t-a', 'Robin asked about rows and shelves.');
    },
  },
  {
    history: 'renewed after a compaction',
    recentTokens: 20_000,
    messageCount: 6,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 2);
      await seed.summary(null, 'Robin asked about rows.');
      await seed.turns(3, 4);
      await seed.openTurn('t-a');
      await seed.renewal();
      await seed.callRound('t-a', 'c-1');
    },
  },
  {
    history: 'with an omitted quiet turn',
    recentTokens: 20_000,
    messageCount: 7,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 1);
      await seed.quietTurn('t-a');
      await seed.turns(2, 2);
      await seed.openTurn('t-b');
    },
  },
  {
    history: 'with a message forgotten before a compaction',
    recentTokens: 20_000,
    messageCount: 7,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 1);
      await seed.forgottenTurn('t-a');
      await seed.summary(null, 'Robin asked about rows.');
      await seed.openTurn('t-b');
    },
  },
  {
    history: 'with a forgotten message and no compaction',
    recentTokens: 20_000,
    messageCount: 4,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 1);
      await seed.forgottenTurn('t-a');
    },
  },
  {
    history: 'whose recent budget cuts inside the first page',
    recentTokens: 200,
    messageCount: 13,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 60);
      await seed.summary(null, 'Robin asked about rows.');
    },
  },
  {
    history: 'whose recent budget cuts inside a later page',
    recentTokens: 1500,
    messageCount: 92,
    writeHistory: async (seed: Seeder) => {
      await seed.turns(1, 80);
      await seed.summary(null, 'Robin asked about rows.');
    },
  },
])('it builds the request that every opened payload gives, for a history $history', async (row) => {
  const ctx = await setupTest();

  await row.writeHistory(ctx.seed);

  const requests = await ctx.readRequests(row.recentTokens);

  expect(requests.built).toStrictEqual(requests.full);
  expect(requests.built.messages).toHaveLength(row.messageCount);
});

test('it opens the pages of recent messages only until the budget cuts', async () => {
  const ctx = await setupTest();

  await ctx.seed.turns(1, 80);
  await ctx.seed.summary(null, 'Robin asked about rows.');

  const requests = await ctx.readRequests(1500);

  // the summary and 2 pages of 50 messages
  expect({ picked: requests.pickedCount, all: requests.allCount }).toStrictEqual({
    picked: 101,
    all: 161,
  });
});
