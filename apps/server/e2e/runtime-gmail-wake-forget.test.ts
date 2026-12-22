import { expect, onTestFinished, test } from 'bun:test';
import {
  connectTestGoogle,
  createTestClient,
  makeHasTool,
  startE2ENixie,
  startFakeGoogleSite,
} from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';

async function setupTest() {
  const google = await startFakeGoogleSite();

  onTestFinished(() => google.stop());

  const nixie = await startE2ENixie({
    googleURL: google.url,
    googleAPI: google.api,
    extraRulesText: [
      'allow-gmail-wake-set:',
      '  outcome: allow',
      '  tools: [gmail.wake_set]',
      '',
    ].join('\n'),
    extraConfig: ['google:', '  gmail:', '    poll_interval: 1m'],
  });

  const server = nixie.harness.start();

  const api = await createTestClient(server);
  const connected = await connectTestGoogle(api, nixie);

  const readModelBodies = () =>
    nixie.model.requests
      .filter((request) => request.path === '/v1/messages')
      .map((request) => JSON.stringify(request.body));

  const countRecords = async (kind: string) => {
    const records = await nixie.readRecords();

    return records.filter((record) => record.kind === kind && record.thread !== 'queue-check')
      .length;
  };

  // Moves the clock one poll on, and waits until that poll commits.
  const advancePoll = async () => {
    const polls = await countRecords('trigger.delivered');

    await nixie.harness.advance(61_000);

    await waitFor(async () => {
      const count = await countRecords('trigger.delivered');

      expect(count).toBeGreaterThan(polls);
    });
  };

  // Waits until this many turns have committed. The first turn starts the guest, which takes a few
  // seconds, so the wait matches the harness's own record wait.
  const waitForTurns = async (count: number) => {
    await waitFor(
      async () => {
        const committed = await countRecords('model.turn_ended');

        expect(committed).toBe(count);
      },
      { intervalMs: 100, timeoutMs: 10_000 },
    );
  };

  return {
    isConversationTurn: makeHasTool('mcp__nixie__gmail_wake_set'),
    google,
    nixie,
    server,
    api,
    connected,
    readModelBodies,
    advancePoll,
    waitForTurns,
  };
}

test('it removes the subject of a Gmail wake from the transcript and later requests when the account is forgotten', async () => {
  const ctx = await setupTest();

  const subject = 'Heron-ledger-7Q2X';

  // the first poll reads the account's place in its history, so the mail below is new
  await ctx.advancePoll();

  ctx.nixie.model.addReplies(
    {
      when: ctx.isConversationTurn,
      toolUse: {
        name: 'mcp__nixie__gmail_wake_set',
        input: { from: ['@library.example.org'], window: '1m' },
      },
    },
    { when: ctx.isConversationTurn, text: 'I will watch for the mail.' },

    // The rule's outcome can land in the inbox while the turn still runs, and the turn then asks
    // the model once more. A later turn takes this reply when it does not.
    { when: ctx.isConversationTurn, text: 'The rule is set.' },
  );

  ignoreRejection(
    ctx.server.request('sendMessage', {
      thread: 'conversation',
      text: 'Wake me when mail from the library arrives.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.waitForTurns(1);

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'I saw the library mail.' });

  ctx.google.gmail.seed({
    from: 'hello@library.example.org',
    subject,
    sentAtMs: ctx.nixie.harness.now(),
  });

  await ctx.advancePoll();
  await ctx.waitForTurns(2);

  const before = ctx.readModelBodies();

  const records = await ctx.nixie.readRecords();

  const priorInputs = records.filter(
    (record) => record.thread === 'conversation' && record.kind === 'model.input_added',
  );

  await ctx.api.client.connections.forget({
    clientActionID: crypto.randomUUID(),
    connection: ctx.connected.connection,
  });

  await ctx.nixie.waitForRecord((record) => record.kind === 'erasure.finished');

  ctx.nixie.model.addReplies({ when: ctx.isConversationTurn, text: 'Nothing new.' });

  ignoreRejection(
    ctx.server.request('sendMessage', { thread: 'conversation', text: 'Anything new?' }),
    'the test kills nixie, which can end the request with no answer',
  );

  await ctx.waitForTurns(3);

  const after = ctx.readModelBodies().find((text) => text.includes('Anything new?'));

  await ctx.server.kill();

  const exit = await ctx.server.waitForExit();

  const earlier = exit.records.filter((record) =>
    priorInputs.some((input) => input.sequence === record.sequence),
  );

  expect(before).toSatisfyAny((text: string) => text.includes(subject));
  expect(after).toBeString();
  expect(after).not.toInclude(subject);
  expect(earlier.length).toBeGreaterThan(0);
  expect(earlier.every((record) => record.erasable.status !== 'readable')).toBeTrue();
});
