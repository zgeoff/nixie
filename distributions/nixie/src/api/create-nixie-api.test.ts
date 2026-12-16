// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, readErrorStatus } from '@heynixie/contract';
import type { Policy } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { createORPCClient } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { nixiePolicy } from '../build-nixie-features.ts';
import type { NixieOperations } from '../build-nixie-features.ts';
import { installNixie } from '../install-nixie.ts';
import { startNixie } from '../start-nixie.ts';
import { createNixieAPI } from './create-nixie-api.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-api-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const installed = installNixie(config);

  invariant(installed.kind === 'installed', 'the install was refused');

  const clock = manualClock(Date.UTC(2031, 2, 4, 9, 0, 0));

  // A synthetic owner token for a local test identity; nothing listens on a network.
  const ownerToken = 'synthetic-owner-token-0123456789abcdef';

  // Starts the standard distribution and its API, and a client that sends each request to the
  // handler with no socket. Every stream a test opens ends before the host stops.
  const startHost = async (policy?: Policy<NixieOperations>) => {
    const running = await startNixie(config, { clock, ...(policy ? { policy } : {}) });

    invariant(running.kind === 'running', 'the host did not start');

    const api = createNixieAPI(running, { ownerToken, pollMs: 20 });
    const streams: AbortController[] = [];

    onTestFinished(async () => {
      for (const stream of streams) {
        stream.abort();
      }

      await running.stop();
    });

    const client = createORPCClient<ContractClient>(
      buildRPCLink({
        baseURL: 'http://nixie.test',
        headers: { [clientHeaderName]: 'test', authorization: `Bearer ${ownerToken}` },
        fetch: (url, init) => api.answerRequest(new Request(url, init)),
      }),
    );

    const follow = async () => {
      const controller = new AbortController();

      const stream = await client.live.follow({}, { signal: controller.signal });

      const events: unknown[] = [];

      streams.push(controller);

      void (async () => {
        try {
          for await (const event of stream) {
            const copy =
              typeof event === 'object' && event !== null
                ? Object.fromEntries(Object.entries(event))
                : event;

            events.push(copy);
          }
        } catch {
          // the test ended the stream
        }
      })();

      return events;
    };

    return { running, client, follow };
  };

  return { clock, startHost };
}

test('it posts a client message once across a restart of the standard distribution', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  const clientMessageID = crypto.randomUUID();

  const sent = await first.client.conversation.send({
    clientMessageID,
    text: 'Pick up the parcel',
  });

  await first.running.stop();

  const second = await ctx.startHost();

  const retry = await second.client.conversation.send({
    clientMessageID,
    text: 'Pick up the parcel',
  });

  const read = await second.client.conversation.read({});

  expect({ sent, retry, texts: read.messages.map((message) => message.state) }).toStrictEqual({
    sent: { messageID: expect.any(String), duplicate: false },
    retry: { messageID: sent.messageID, duplicate: true },
    texts: ['present'],
  });
});

test('it answers HELD for a post the policy holds, and posts it once the owner approves', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...nixiePolicy,
    'conversation.post': () => ({ kind: 'hold', reason: 'every post waits in this test' }),
  });

  const held = await host.client.conversation
    .send({ clientMessageID: crypto.randomUUID(), text: 'Door code 5521' })
    .catch((error: unknown) => error);

  const listed = await host.client.approvals.list({});

  const holdID = listed.holds[0]?.holdID ?? '';

  const answered = await host.client.approvals.answer({ holdID, verdict: 'approve' });
  const read = await host.client.conversation.read({});
  const activity = await host.client.activity.list({ limit: 200 });

  const core = activity.entries.filter((entry) => entry.kind.startsWith('core.'));

  expect({
    held: held instanceof Error && 'code' in held ? [held.code, readErrorStatus(held)] : null,
    listed: listed.holds.map((hold) => [hold.operation, hold.actor]),
    answered,
    read: read.messages.map((message) => (message.state === 'present' ? message.text : null)),
    core: core.map((entry) => [entry.kind, entry.operation, entry.outcome]),
    words: JSON.stringify([listed, activity]).includes('5521'),
  }).toStrictEqual({
    held: ['HELD', 409],
    listed: [['conversation.post', 'owner']],
    answered: { state: 'done' },
    read: ['Door code 5521'],
    core: [
      ['core.held', 'conversation.post', null],
      ['core.settled', 'conversation.post', 'done'],
    ],
    words: false,
  });
});

test('it answers DENIED for a forget the policy denies, and keeps the message', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...nixiePolicy,
    'conversation.forget': () => ({ kind: 'deny', reason: 'forgetting is off in this test' }),
  });

  const sent = await host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Keep me',
  });

  const denied = await host.client.conversation
    .forget({ messageID: sent.messageID })
    .catch((error: unknown) => error);

  const read = await host.client.conversation.read({});

  expect({
    denied:
      denied instanceof Error && 'code' in denied ? [denied.code, readErrorStatus(denied)] : null,
    state: read.messages[0]?.state,
  }).toStrictEqual({ denied: ['DENIED', 403], state: 'present' });
});

test('it streams a reminder that arrives with no signal, as a message from its sender', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const events = await host.follow();

  const owner = host.running.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  await host.running.client(owner).call('reminders.set', {
    text: 'Stretch',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 5, 0),
  });

  ctx.clock.advance(10 * 60_000);

  await host.running.idle();

  ctx.clock.advance(10 * 60_000);

  await host.running.idle();

  await waitFor(() => {
    expect(events).toContainEqual({
      kind: 'message',
      message: expect.objectContaining({ from: 'sender', sender: 'reminders' }),
    });
  });
});

test('it refuses an owner token shorter than 32 characters', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  expect(() => createNixieAPI(host.running, { ownerToken: 'short' })).toThrow(
    'give createNixieAPI an owner token of at least 32 characters',
  );
});

test('it posts a held keyed send once when the owner approves it and its retry', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...nixiePolicy,
    'conversation.post': () => ({ kind: 'hold', reason: 'every post waits in this test' }),
  });

  const clientMessageID = crypto.randomUUID();

  for (let attempt = 0; attempt < 2; attempt++) {
    await host.client.conversation
      .send({ clientMessageID, text: 'Book the vet' })
      .catch((error: unknown) => error);
  }

  const listed = await host.client.approvals.list({});

  const answers = [];

  for (const hold of listed.holds) {
    const answered = await host.client.approvals.answer({
      holdID: hold.holdID,
      verdict: 'approve',
    });

    answers.push(answered);
  }

  const read = await host.client.conversation.read({});

  expect({ cards: listed.holds.length, answers, count: read.messages.length }).toStrictEqual({
    cards: 2,
    answers: [{ state: 'done' }, { state: 'done' }],
    count: 1,
  });
});
