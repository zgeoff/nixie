import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { installNixie } from '../install-nixie.ts';
import { collectToolResults } from './collect-tool-results.ts';
import { startJourneyHost } from './start-journey-host.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const installed = installNixie({ dataPath, rootKeyPath });

  invariant(installed.kind === 'installed', 'the install was refused');

  const start = async (rulesText: string, answers: readonly ScriptedAnswer[]) => {
    const api = buildScriptedFetch(answers);

    const host = await startJourneyHost({ folder, dataPath, rootKeyPath, rulesText, api });

    // The owner's view of the conversation through the served API, one entry per message.
    const readTexts = async () => {
      const read = await host.served.conversation.read({});

      return read.messages.map((message) => (message.state === 'present' ? message.text : null));
    };

    const waitForMessages = (count: number) =>
      waitFor(
        async () => {
          const texts = await readTexts();

          expect(texts).toHaveLength(count);
        },
        { timeoutMs: 50_000 },
      );

    return { ...host, api, readTexts, waitForMessages };
  };

  return { start };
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

test("it keeps nothing of the model's held memory write the owner rejects over the served API, and tells the model it did not run", async () => {
  const ctx = await setupTest();

  const host = await ctx.start(
    ['allow-reads:', '  outcome: allow', '  effects: [read]'].join('\n'),
    [
      buildMessagesStream({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_journey_3',
            name: 'memory_remember',
            input: { text: 'The owner hides a key under the quince.', subject: 'owner' },
          },
        ],
        stopReason: 'tool_use',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'Remembering that waits for your approval.' }],
        stopReason: 'end_turn',
      }),
      buildMessagesStream({
        blocks: [{ type: 'text', text: 'I will not keep it.' }],
        stopReason: 'end_turn',
      }),
    ],
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'The spare key is under the quince.',
  });

  await host.waitForMessages(2);

  const listed = await host.served.approvals.list({});

  const [hold] = listed.holds;

  invariant(hold !== undefined, 'the memory write did not hold');

  const answered = await host.served.approvals.answer({
    holdID: hold.holdID,
    verdict: 'reject',
    cardHash: hold.cardHash,
  });

  await host.waitForMessages(3);

  const found = await host.served.memory.find({ query: 'key quince' });
  const after = await host.served.approvals.list({});

  expect({
    answered,
    found: found.items,
    after: after.holds,
    afterRejection: host.api.requests[2]?.body,
  }).toStrictEqual({
    answered: { state: 'rejected' },
    found: [],
    after: [],
    afterRejection: expect.stringContaining('was rejected by the owner, so it did not run.'),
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
