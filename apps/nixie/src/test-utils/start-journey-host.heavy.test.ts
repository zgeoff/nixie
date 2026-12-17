import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildTaskRoute } from './build-task-route.ts';
import { collectToolResults } from './collect-tool-results.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { readWebClientBuild } from './read-web-client-build.ts';
import { startJourneyHost } from './start-journey-host.ts';
import type { JourneyHost, JourneyHostPlan } from './start-journey-host.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-'));

  const hosts: JourneyHost[] = [];

  // set once the test has finished, so a body that timed out starts no host the hook never stops
  const state = { isFinished: false };

  // Bun runs these hooks first in, first out, so this one stops every host the test started
  // before the folder that holds their store and sockets goes.
  onTestFinished(async () => {
    state.isFinished = true;

    const stopped = await Promise.allSettled(hosts.map((host) => host.stop()));

    await rm(folder, { recursive: true, force: true });

    const failed = stopped.find((outcome) => outcome.status === 'rejected');

    invariant(
      failed === undefined,
      `a journey host did not stop cleanly: ${String(failed?.reason)}`,
    );
  });

  // NIXIE_JOURNEY_STORE names the folder where the v1 import wrote a store, to run every journey
  // on that store; unset, each journey runs on a fresh install.
  const store = await writeJourneyStore(folder, process.env['NIXIE_JOURNEY_STORE']);

  // the messages the store held before the journey, which an imported store has
  const before: { count?: number } = {};

  // Starts the journey host on this store with the owner's rules and the provider's API.
  const startOn = async (
    plan: Pick<
      JourneyHostPlan,
      'rulesText' | 'api' | 'definitionsDir' | 'webDir' | 'encoderDir' | 'clock'
    > &
      Partial<Pick<JourneyHostPlan, 'port'>>,
  ) => {
    const api = plan.api;

    invariant(!state.isFinished, 'the test has finished, so it starts no host');

    const host = await startJourneyHost({
      folder,
      dataPath: store.dataPath,
      rootKeyPath: store.rootKeyPath,
      port: 0,
      ...plan,
    });

    hosts.push(host);

    // a host that finished starting after the hook stopped the others stops here
    const late = state.isFinished ? host.stop() : Promise.resolve();

    await late;

    invariant(!state.isFinished, 'the test has finished, so its host stopped');

    const opened = await host.served.conversation.read({});

    before.count ??= opened.messages.length;

    // The owner's view of the journey's messages through the served API, one entry per message.
    const readTexts = async () => {
      const read = await host.served.conversation.read({});

      return read.messages
        .slice(before.count)
        .map((message) => (message.state === 'present' ? message.text : null));
    };

    const waitForMessages = (count: number) =>
      waitFor(
        async () => {
          const texts = await readTexts();

          expect(texts).toHaveLength(count);
        },
        { timeoutMs: 50_000 },
      );

    // The session cookie is Secure, which a browser keeps on plain HTTP only for localhost.
    const webURL = (host.running.url ?? '').replace('127.0.0.1', 'localhost');

    return {
      ...host,
      api,
      readTexts,
      waitForMessages,
      webURL,
      port: Number(new URL(webURL).port),

      // what nixie enrol-code prints, through the operator's host client
      issueCode: async () => {
        const issued = await host.running.hostClient().call('devices.issue-operator-code', {});

        invariant(issued.kind === 'done', 'the operator code was refused');

        return issued.value.code;
      },
    };
  };

  const start = (rulesText: string, answers: readonly ScriptedAnswer[]) =>
    startOn({ rulesText, api: buildScriptedFetch(answers) });

  const writeSkill = async (name: string, skillText: string) => {
    const definitionsDir = join(folder, 'definitions');

    await Bun.write(join(definitionsDir, 'nixie.yaml'), `format: 7\nskills: [${name}]\n`);
    await Bun.write(join(definitionsDir, 'skills', name, 'SKILL.md'), skillText);

    return definitionsDir;
  };

  return { start, startOn, writeSkill };
}

test('it remembers a fact through the sandboxed model guest and hands the tool result back to the model, over the served API', async () => {
  const ctx = await setupTest();

  const host = await ctx.start(
    ['allow-memory-writes:', '  outcome: allow', '  effects: [memory_write]'].join('\n'),
    [
      buildMessagesStream({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_journey_1',
            name: 'memory_remember',
            input: { text: 'The owner keeps bees in the orchard.', subject: 'owner' },
          },
        ],
        stopReason: 'tool_use',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'I will remember the bees.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'I keep bees in the orchard.',
  });

  await host.waitForMessages(2);

  const texts = await host.readTexts();
  const found = await host.served.memory.find({ query: 'bees orchard' });

  const secondBody = host.api.requests[1]?.body ?? '{}';

  expect({
    texts,
    found: found.items.map((item) => [item.text, item.provenance]),
    requests: host.api.requests.length,
    toolResults: collectToolResults(secondBody),
  }).toStrictEqual({
    texts: ['I keep bees in the orchard.', 'I will remember the bees.'],
    found: [['The owner keeps bees in the orchard.', 'untrusted']],
    requests: 2,
    toolResults: [{ toolUseID: 'toolu_journey_1', isError: false, text: expect.any(String) }],
  });
});

test("it runs the model's held memory write once the owner approves it over the served API, and tells the model it ran", async () => {
  const ctx = await setupTest();

  const host = await ctx.start(
    ['allow-reads:', '  outcome: allow', '  effects: [read]'].join('\n'),
    [
      buildMessagesStream({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_journey_2',
            name: 'memory_remember',
            input: { text: 'The owner waters the figs on Sundays.', subject: 'owner' },
          },
        ],
        stopReason: 'tool_use',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Remembering that waits for your approval.' }],
        stopReason: 'end_turn',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Now I remember the figs.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'I water the figs on Sundays.',
  });

  await host.waitForMessages(2);

  const listed = await host.served.approvals.list({});

  const [hold] = listed.holds;

  invariant(hold !== undefined, 'the memory write did not hold');

  const answered = await host.served.approvals.answer({
    holdID: hold.holdID,
    verdict: 'approve',
    cardHash: hold.cardHash,
  });

  await host.waitForMessages(3);

  const texts = await host.readTexts();
  const found = await host.served.memory.find({ query: 'figs Sundays' });

  expect({
    held: [hold.operation, hold.actor],
    answered,
    texts,
    found: found.items.map((item) => item.text),
    heldResult: collectToolResults(host.api.requests[1]?.body ?? '{}'),
    afterApproval: host.api.requests[2]?.body,
  }).toStrictEqual({
    held: ['memory.remember', 'assistant'],
    answered: { state: 'done' },
    texts: [
      'I water the figs on Sundays.',
      'Remembering that waits for your approval.',
      'Now I remember the figs.',
    ],
    found: ['The owner waters the figs on Sundays.'],
    heldResult: [
      {
        toolUseID: 'toolu_journey_2',
        isError: false,
        text: expect.stringContaining("It waits for the owner's approval"),
      },
    ],
    afterApproval: expect.stringContaining('was approved, and it ran.'),
  });
});

test("it refuses the model's memory write under the owner's deny rule, keeps nothing, and hands the model an error result", async () => {
  const ctx = await setupTest();

  const host = await ctx.start(
    ['refuse-memory-writes:', '  outcome: deny', '  effects: [memory_write]'].join('\n'),
    [
      buildMessagesStream({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_journey_4',
            name: 'memory_remember',
            input: { text: 'The owner keeps the gate code in the shed.', subject: 'owner' },
          },
        ],
        stopReason: 'tool_use',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Your rules do not let me keep that.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'The gate code is in the shed.',
  });

  await host.waitForMessages(2);

  const found = await host.served.memory.find({ query: 'gate code shed' });
  const listed = await host.served.approvals.list({});

  expect({
    found: found.items,
    holds: listed.holds,
    toolResults: collectToolResults(host.api.requests[1]?.body ?? '{}'),
  }).toStrictEqual({
    found: [],
    holds: [],
    toolResults: [
      {
        toolUseID: 'toolu_journey_4',
        isError: true,
        text: expect.stringContaining("The owner's rules refuse this call"),
      },
    ],
  });
});

test('it recalls a remembered fact into the model request after a restart, for a device enrolled before it, and leaves it out once the owner forgets it', async () => {
  const ctx = await setupTest();

  const rulesText = ['allow-memory-writes:', '  outcome: allow', '  effects: [memory_write]'].join(
    '\n',
  );

  const first = await ctx.start(rulesText, [
    buildMessagesStream({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_journey_5',
          name: 'memory_remember',
          input: { text: 'The owner keeps bees at hive-plot-QX7ZK.', subject: 'owner' },
        },
      ],
      stopReason: 'tool_use',
    }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
  ]);

  await first.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'My bees are at hive-plot-QX7ZK.',
  });

  await first.waitForMessages(2);
  await first.stop();

  const api = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Your bees are at hive-plot-QX7ZK.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'I hold nothing about your bees.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const second = await ctx.startOn({ rulesText, api, port: first.port });

  await first.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Where are my bees?',
  });

  await second.waitForMessages(4);

  const found = await first.served.memory.find({ query: 'bees hive' });

  const [item] = found.items;

  invariant(item !== undefined, 'the remembered fact did not survive the restart');

  await first.served.memory.forget({ item: item.itemID, version: item.version });

  await first.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'And now, where are my bees?',
  });

  await second.waitForMessages(6);

  const texts = await second.readTexts();
  const after = await first.served.memory.find({ query: 'bees hive' });

  expect({
    recalledAfterRestart: api.requests[0]?.body.includes(
      'The owner keeps bees at hive-plot-QX7ZK.',
    ),
    afterForget: api.requests[1]?.body.includes('The owner keeps bees at hive-plot-QX7ZK.'),
    found: after.items,
    lastReply: texts.at(-1),
  }).toStrictEqual({
    recalledAfterRestart: true,
    afterForget: false,
    found: [],
    lastReply: 'I hold nothing about your bees.',
  });
});

test("it shows the model the owner's skill on its first call of a tool the skill covers, then runs the retried call", async () => {
  const ctx = await setupTest();

  const definitionsDir = await ctx.writeSkill(
    'seedlings',
    '---\nname: seedlings\ndescription: Times the watering of seedlings.\ncovered-tools: [reminder.set]\n---\nSet each reminder for early morning.\n',
  );

  const dueAtMs = Date.now() + 86_400_000;

  const call = {
    type: 'tool_use',
    name: 'reminders_set',
    input: { text: 'Water the seedlings', dueAtMs },
  } as const;

  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ ...call, id: 'toolu_journey_6a' }], stopReason: 'tool_use' }),
    buildMessagesStream({ blocks: [{ ...call, id: 'toolu_journey_6b' }], stopReason: 'tool_use' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Set.' }], stopReason: 'end_turn' }),
  ]);

  const host = await ctx.startOn({
    rulesText: ['allow-scheduling:', '  outcome: allow', '  effects: [schedule]'].join('\n'),
    api,
    definitionsDir,
  });

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Remind me to water the seedlings.',
  });

  await host.waitForMessages(2);

  const listed = await host.served.reminders.list({});

  expect({
    catalog: api.requests[0]?.body.includes('seedlings: Times the watering'),
    results: collectToolResults(api.requests[2]?.body ?? '{}'),
    reminders: listed.reminders
      .filter((reminder) => reminder.text === 'Water the seedlings')
      .map((reminder) => [reminder.text, reminder.state]),
  }).toStrictEqual({
    catalog: true,
    results: [
      {
        toolUseID: 'toolu_journey_6a',
        isError: true,
        text: expect.stringMatching(
          /^reminders_set did not run\. The skill seedlings covers it\./u,
        ),
      },
      { toolUseID: 'toolu_journey_6b', isError: false, text: expect.any(String) },
    ],
    reminders: [['Water the seedlings', 'scheduled']],
  });
});

test('it runs a task the model delegates in its own sandboxed guest, and the owner reads its report and the activity over the served API', async () => {
  const ctx = await setupTest();

  const conversation = buildScriptedFetch([
    buildMessagesStream({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_journey_7',
          name: 'tasks_start',
          input: { name: 'Seeds', brief: 'Find which seeds want sowing this week.', tools: [] },
        },
      ],
      stopReason: 'tool_use',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'I have started a task on it.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'The task says to sow the beans.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const task = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow the beans this week.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const host = await ctx.startOn({
    rulesText: ['allow-writes:', '  outcome: allow', '  effects: [write]'].join('\n'),
    api: buildTaskRoute('Seeds', task, conversation),
  });

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'What should I sow?',
  });

  await host.waitForMessages(4);

  const texts = await host.readTexts();
  const activity = await host.served.activity.list({ limit: 200 });

  expect({
    texts,
    taskRequests: task.requests.length,
    taskActivity: activity.entries
      .filter((entry) => entry.subject.type === 'task')
      .map((entry) => [entry.kind, entry.actor]),
  }).toStrictEqual({
    texts: [
      'What should I sow?',
      'I have started a task on it.',
      'Report from the task "Seeds":\n\nSow the beans this week.',
      'The task says to sow the beans.',
    ],
    taskRequests: 1,
    taskActivity: [
      ['tasks.started', 'assistant'],
      ['tasks.replied', 'system'],
      ['tasks.ended', 'system'],
    ],
  });
});

test('it runs a task the model scheduled once nixie starts again after its time passed while stopped', async () => {
  const ctx = await setupTest();

  const rulesText = ['allow-scheduling:', '  outcome: allow', '  effects: [schedule]'].join('\n');

  // nixie's clock moves only when the test moves it, so the task falls due only while nixie is
  // stopped, however slowly the host starts
  const startMs = Date.now();
  const atMs = startMs + 3_600_000;
  const firstClock = manualClock(startMs);
  const firstTask = buildScriptedFetch([]);

  const firstConversation = buildScriptedFetch([
    buildMessagesStream({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_journey_8',
          name: 'tasks_schedule',
          input: {
            name: 'Watering',
            brief: 'Check whether the raised beds need water.',
            tools: [],
            at: new Date(atMs).toISOString(),
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'I scheduled the check.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const first = await ctx.startOn({
    rulesText,
    clock: firstClock,
    api: buildTaskRoute('Watering', firstTask, firstConversation),
  });

  await first.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Check the raised beds in an hour.',
  });

  await waitFor(
    async () => {
      firstClock.advance(500);

      const texts = await first.readTexts();

      expect(texts).toHaveLength(2);
    },
    { timeoutMs: 50_000 },
  );

  const firstStoppedAtMs = firstClock.now();

  await first.stop();

  const task = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'The beds are dry.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const conversation = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'The watering check says the beds are dry.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const secondClock = manualClock(atMs + 3_600_000);

  const second = await ctx.startOn({
    rulesText,
    clock: secondClock,
    api: buildTaskRoute('Watering', task, conversation),
  });

  const texts = await waitFor(
    async () => {
      secondClock.advance(500);

      const shown = await second.readTexts();

      expect(shown).toHaveLength(4);

      return shown;
    },
    { timeoutMs: 50_000 },
  );

  expect({
    isStoppedBeforeDue: firstStoppedAtMs < atMs,
    taskRequestsBeforeStop: firstTask.requests.length,
    taskRequestsAfterStart: task.requests.length,
    texts,
  }).toStrictEqual({
    isStoppedBeforeDue: true,
    taskRequestsBeforeStop: 0,
    taskRequestsAfterStart: 1,
    texts: [
      'Check the raised beds in an hour.',
      'I scheduled the check.',
      'Report from the task "Watering":\n\nThe beds are dry.',
      'The watering check says the beds are dry.',
    ],
  });
});

test("it compacts a full context into the model's summary, continues from it, and erases the summary once the owner forgets a message it covers", async () => {
  const ctx = await setupTest();

  const api = buildScriptedFetch([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Leeks like deep trenches.' }],
      stopReason: 'end_turn',
      usage: { input: 170_000, output: 9, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'SUMMARY-MARKER-71: the owner plants leeks in trenches.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Earth them up in a month.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Water them weekly.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const host = await ctx.startOn({
    rulesText: ['allow-reads:', '  outcome: allow', '  effects: [read]'].join('\n'),
    api,
  });

  const planted = await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'I planted LEEK-ROW-42 in trenches.',
  });

  await host.waitForMessages(2);

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'What next for the leeks?',
  });

  await host.waitForMessages(4);
  await host.served.conversation.forget({ messageID: planted.messageID });

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'And after that?',
  });

  await host.waitForMessages(6);

  const continued = api.requests[2]?.body ?? '';
  const afterForget = api.requests[3]?.body ?? '';

  expect({
    requests: api.requests.length,
    continuedFromSummary: continued.includes('SUMMARY-MARKER-71'),
    keptRecentExchange: continued.includes('LEEK-ROW-42'),
    summaryAfterForget: afterForget.includes('SUMMARY-MARKER-71'),
    originalAfterForget: afterForget.includes('LEEK-ROW-42'),
  }).toStrictEqual({
    requests: 4,
    continuedFromSummary: true,
    keptRecentExchange: true,
    summaryAfterForget: false,
    originalAfterForget: false,
  });
});

test('it shows the owner, in Chrome on the served web client, the reply the sandboxed model gives after its tool call', async () => {
  const ctx = await setupTest();

  const host = await ctx.startOn({
    rulesText: ['allow-memory-writes:', '  outcome: allow', '  effects: [memory_write]'].join('\n'),
    api: buildScriptedFetch([
      buildMessagesStream({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_journey_11',
            name: 'memory_remember',
            input: { text: 'The owner grows sweet peas by the fence.', subject: 'owner' },
          },
        ],
        stopReason: 'tool_use',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'I will remember the sweet peas.' }],
        stopReason: 'end_turn',
      }),
    ]),
    webDir: readWebClientBuild(),
  });

  const page = await openBrowserPage(host.webURL, host.issueCode);

  await page.signIn();
  await page.send('I grow sweet peas by the fence.');

  const shown = await page.waitForText('I will remember the sweet peas.', 60_000);
  const found = await host.served.memory.find({ query: 'sweet peas fence' });

  expect({
    ownerShown: shown.includes('I grow sweet peas by the fence.'),
    found: found.items.map((item) => item.text),
    toolResults: collectToolResults(host.api.requests[1]?.body ?? '{}'),
  }).toStrictEqual({
    ownerShown: true,
    found: ['The owner grows sweet peas by the fence.'],
    toolResults: [{ toolUseID: 'toolu_journey_11', isError: false, text: expect.any(String) }],
  });
});

test.skipIf((process.env['NIXIE_ENCODER_DIR'] ?? '') === '')(
  'it finds what the model remembered by meaning with the pinned encoder, which keyword search alone misses',
  async () => {
    const ctx = await setupTest();

    const rulesText = [
      'allow-memory-writes:',
      '  outcome: allow',
      '  effects: [memory_write]',
    ].join('\n');

    const first = await ctx.startOn({
      rulesText,
      api: buildScriptedFetch([
        buildMessagesStream({
          blocks: [
            {
              type: 'tool_use',
              id: 'toolu_journey_12',
              name: 'memory_remember',
              input: { text: 'The owner keeps bees in the orchard.', subject: 'owner' },
            },
          ],
          stopReason: 'tool_use',
        }),
        buildMessagesStream({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
      ]),
      encoderDir: process.env['NIXIE_ENCODER_DIR'] ?? '',
    });

    await first.served.conversation.send({
      clientMessageID: crypto.randomUUID(),
      text: 'I keep bees in the orchard.',
    });

    await first.waitForMessages(2);

    const byMeaning = await waitFor(
      async () => {
        const found = await first.served.memory.find({ query: 'honey insects' });

        const texts = found.items.map((item) => item.text);

        expect(texts).toContain('The owner keeps bees in the orchard.');

        return texts;
      },
      { timeoutMs: 30_000 },
    );

    await first.stop();
    await ctx.startOn({ rulesText, api: buildScriptedFetch([]), port: first.port });

    const byKeyword = await first.served.memory.find({ query: 'honey insects' });

    expect({
      isFoundByMeaning: byMeaning.includes('The owner keeps bees in the orchard.'),
      isFoundByKeyword: byKeyword.items.some(
        (item) => item.text === 'The owner keeps bees in the orchard.',
      ),
    }).toStrictEqual({ isFoundByMeaning: true, isFoundByKeyword: false });
  },
);
