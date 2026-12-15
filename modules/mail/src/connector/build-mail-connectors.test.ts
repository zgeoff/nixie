import { expect, onTestFinished, test } from 'bun:test';
import { claimAction, runActionAttempt } from '@heynixie/actions';
import { buildActionSeeder, claimTestAction } from '@heynixie/actions/test-utils';
import type { JSONObject, LogTables } from '@heynixie/log/records';
import { readRecords, removeRecordKey } from '@heynixie/log/records';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { startTriggerSources } from '@heynixie/triggers/source';
import { readWakeRules } from '@heynixie/triggers/wake';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildOutgoingMail } from '../parse/build-outgoing-mail';
import { parseMail } from '../parse/parse-mail';
import { buildMailSource } from '../source/build-mail-source';
import { readMailPage } from '../store/read-mail-page';
import { readMailRow } from '../store/read-mail-row';
import type { MemoryMail } from '../test-utils';
import { seedReceivedMail, startTestMail } from '../test-utils';
import type { MailHost } from '../types';
import { buildMailConnectors } from './build-mail-connectors';

async function setupTest() {
  const mail = await startTestMail();

  const taskSeed = buildTaskSeeder({ context: mail.tasks });
  const actionSeed = buildActionSeeder({ context: mail.tasks });

  const starter = await taskSeed.conversationStep();

  return {
    ...mail,
    runNext: async (connectors: ReturnType<typeof buildMailConnectors>) => {
      const lease = await claimTestAction(mail.tasks, { holder: 'runner', leaseMs: 60_000 });

      await runActionAttempt(mail.tasks, lease, { connectors, leaseMs: 60_000 });
    },
    queueSend: async (tool: string, args: JSONObject) => {
      const action = await actionSeed.action({ step: starter.claim, tool, arguments: args });

      return {
        actionID: action.action_id,
        tool,
        arguments: args,
        attempt: 1,
        snapshotHash: 'sha256:test',
        idempotencyKey: `key-${action.action_id}`,
        destinations: [],
        actionHash: action.action_hash,
        deadlineAt: null,
      };
    },
    readRules: () =>
      readWakeRules(mail.writer.db, {
        mailbox: { kind: 'own', key: 'mail' },
        at: mail.clock.now(),
      }),
    receive: (incoming: MemoryMail) => seedReceivedMail(mail, incoming),

    // makes the text of a stored mail unreadable, as a forget does
    forget: async (shortID: string) => {
      const row = await readMailRow(mail.context.log, shortID);

      invariant(row !== null, 'the mail is stored');

      const record = await mail.writer.db
        .$extendTables<LogTables>()
        .selectFrom('records')
        .select('key_id')
        .where('sequence', '=', row.record_sequence)
        .executeTakeFirstOrThrow();

      invariant(record.key_id !== null, 'the mail holds a key');

      await removeRecordKey(mail.context.log, record.key_id);
    },
  };
}

test('it sends the mail from the assistant and writes the sent mail with its reply rule', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you extend my loan by a week?',
    replyWake: '2d',
  });

  const response = await ctx.connectors.get('mail.send')?.run(attempt);

  const [sent] = ctx.host.readSent();

  const rules = await ctx.readRules();

  expect(response).toMatchObject({ kind: 'success', result: { replyRule: rules[0]?.shortID } });

  expect(parseMail(sent?.raw ?? new Uint8Array())).toMatchObject({
    messageID: `${attempt.actionID}@nixie.example.org`,
    from: 'assistant@nixie.example.org',
    to: ['hello@library.example.org'],
    subject: 'A question',
  });

  expect(rules.map((rule) => [rule.origin, rule.target, rule.expiresAt])).toStrictEqual([
    ['reply', { kind: 'conversation' }, ctx.clock.now() + 2 * 86_400_000],
  ]);
});

test('it shows the original sender when the assistant reads sent mail after changing address', async () => {
  const ctx = await setupTest();

  const original = 'dispatch@nixie.example.org';

  const connectors = buildMailConnectors(
    { ...ctx.context, settings: { ...ctx.context.settings, address: original } },
    ctx.host,
  );

  const attempt = await ctx.queueSend('mail.send', {
    to: ['inbox@workshop.example.org'],
    subject: 'Print order',
    text: 'Please use blue paper.',
  });

  const sent = await connectors.get('mail.send')?.run(attempt);

  invariant(sent?.kind === 'success');

  const opened = await ctx.callTool('mail.read', { message: sent.result['message'] });

  expect(opened).toMatchObject({ status: 'ok', record: { from: original } });
});

test('it keeps the acknowledged sender when the first local write fails', async () => {
  const ctx = await setupTest();

  const original = 'press@nixie.example.org';
  const failure = { pending: true };

  const connectors = buildMailConnectors(
    {
      ...ctx.context,
      settings: { ...ctx.context.settings, address: original },
      definitions: () => {
        if (failure.pending) {
          failure.pending = false;
          throw new Error('write interrupted');
        }

        return ctx.context.definitions();
      },
    },
    ctx.host,
  );

  const attempt = await ctx.queueSend('mail.send', {
    to: ['inbox@workshop.example.org'],
    subject: 'Proof',
    text: 'Use the second draft.',
    replyWake: 'off',
  });

  const connector = connectors.get('mail.send');

  invariant(connector);

  const failed = await connector.run(attempt).catch((error: unknown) => error);

  invariant(failed instanceof Error && failed.message === 'write interrupted');

  const found = await ctx.connectors.get('mail.send')?.check?.(attempt);

  invariant(found?.kind === 'found');

  const opened = await ctx.callTool('mail.read', { message: found.result['message'] });

  expect(opened).toMatchObject({ status: 'ok', record: { from: original } });
});

test('it registers no reply rule for a send with the reply wake off', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A note',
    text: 'No answer needed.',
    replyWake: 'off',
  });

  const response = await ctx.connectors.get('mail.send')?.run(attempt);
  const rules = await ctx.readRules();

  expect(response).toMatchObject({ kind: 'success', result: { replyRule: null } });
  expect(rules).toStrictEqual([]);
});

test('it refuses a send whose reply wake runs past 3650 days, and sends nothing', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A note',
    text: 'Please answer.',
    replyWake: '3651d',
  });

  const response = await ctx.connectors.get('mail.send')?.run(attempt);

  expect(response).toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('BAD_DURATION'),
  });

  expect(ctx.host.readSent()).toStrictEqual([]);
});

test('it ends the window of a reply rule at its expiry, when the expiry is shorter than the window', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A note',
    text: 'Please answer.',
    replyWake: '1m',
  });

  await ctx.connectors.get('mail.send')?.run(attempt);

  const rules = await ctx.readRules();

  expect(rules.map((rule) => [rule.windowMs, rule.expiresAt])).toStrictEqual([
    [60_000, ctx.clock.now() + 60_000],
  ]);
});

test('it takes the deployment reply expiry for a send that sets none', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you help?',
  });

  await ctx.connectors.get('mail.send')?.run(attempt);

  const rules = await ctx.readRules();

  expect(rules.map((rule) => rule.expiresAt)).toStrictEqual([
    ctx.clock.now() + ctx.context.settings.wake.reply_expiry,
  ]);
});

test('it answers a reply in the thread of the mail it answers, and sets its reply rule there', async () => {
  const ctx = await setupTest();

  const received = await ctx.receive({
    from: 'hello@library.example.org',
    subject: 'Your loan',
    text: 'Your loan is due.',
    messageID: 'loan-1@library.example.org',
  });

  const attempt = await ctx.queueSend('mail.reply', {
    message: received.shortID,
    text: 'Thank you, I will return it.',
  });

  const response = await ctx.connectors.get('mail.reply')?.run(attempt);

  const [sent] = ctx.host.readSent();

  const rules = await ctx.readRules();

  expect(response).toMatchObject({ kind: 'success', result: { thread: received.threadShortID } });

  expect(parseMail(sent?.raw ?? new Uint8Array())).toMatchObject({
    to: ['hello@library.example.org'],
    subject: 'Re: Your loan',
    references: ['loan-1@library.example.org', 'loan-1@library.example.org'],
  });

  expect(rules.map((rule) => rule.match)).toStrictEqual([{ thread: received.threadShortID }]);
});

test('it refuses a reply to a mail that does not exist', async () => {
  const ctx = await setupTest();
  const attempt = await ctx.queueSend('mail.reply', { message: 'mnotamail00', text: 'Hello.' });
  const response = await ctx.connectors.get('mail.reply')?.run(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason: 'UNKNOWN_MESSAGE: no mail has the ID mnotamail00',
  });
});

test('it finds a send at the host by its Message-ID, and writes its record and reply rule once', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you help?',
  });

  const mail = buildOutgoingMail({
    messageID: `${attempt.actionID}@nixie.example.org`,
    from: 'assistant@nixie.example.org',
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you help?',
    references: [],
    files: [],
    sentAt: ctx.clock.now(),
  });

  invariant(mail !== null, 'the draft is valid');

  await ctx.host.send(mail);

  const first = await ctx.connectors.get('mail.send')?.check?.(attempt);
  const second = await ctx.connectors.get('mail.send')?.check?.(attempt);
  const rules = await ctx.readRules();

  expect(first).toMatchObject({ kind: 'found' });
  expect(second).toStrictEqual(first);
  expect(rules).toHaveLength(1);
});

test('it reads a recovered message without recording the checking address as the sender', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['desk@archive.example.org'],
    subject: 'Catalogue',
    text: 'Please send a copy.',
  });

  const connectors = buildMailConnectors(
    { ...ctx.context, settings: { ...ctx.context.settings, address: 'lookup@nixie.example.org' } },
    { ...ctx.host, readSentTexts: () => Promise.resolve({ hostMessageID: 'stored-mail' }) },
  );

  const found = await connectors.get('mail.send')?.check?.(attempt);

  invariant(found?.kind === 'found');

  const opened = await ctx.callTool('mail.read', { message: found.result['message'] });

  expect(opened).toMatchObject({ status: 'ok', record: { from: ctx.context.settings.address } });
});

test.each([
  {
    tool: 'mail.send',
    queue: (ctx: Awaited<ReturnType<typeof setupTest>>) =>
      ctx.queueSend('mail.send', {
        to: ['desk@museum.example.org'],
        subject: 'Exhibition',
        text: 'Please reserve two places.',
      }),
  },
  {
    tool: 'mail.reply',
    queue: async (ctx: Awaited<ReturnType<typeof setupTest>>) => {
      const received = await ctx.receive({
        from: 'desk@museum.example.org',
        subject: 'Exhibition',
        text: 'How many places would you like?',
      });

      return ctx.queueSend('mail.reply', { message: received.shortID, text: 'Two, please.' });
    },
  },
])('it asks the user when the host cannot find an uncertain $tool', async (row) => {
  const ctx = await setupTest();
  const attempt = await row.queue(ctx);

  const connectors = buildMailConnectors(ctx.context, {
    ...ctx.host,
    send: async (mail) => {
      await ctx.host.send(mail);

      throw new Error('connection lost');
    },
    readSentTexts: () => Promise.resolve(null),
  });

  await ctx.runNext(connectors);

  ctx.clock.advance(60_000);

  await ctx.runNext(connectors);

  const outcomes = await readRecords(ctx.tasks.log, {
    afterSequence: 0,
    kinds: ['action.outcome'],
  });

  expect(outcomes.map((entry) => entry.record.payload)).toStrictEqual([
    {
      actionID: attempt.actionID,
      tool: row.tool,
      status: 'unknown',
      attempt: 1,
      reason: 'ambiguous',
      ownerReason: 'not_found_ask',
    },
  ]);

  const next = await claimAction(ctx.tasks, { holder: 'runner', leaseMs: 60_000 });

  expect(next).toBeNull();
  expect(ctx.host.readSent()).toHaveLength(1);
});

test('it finds nothing at the host for a send that never went out', async () => {
  const ctx = await setupTest();

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you help?',
  });

  const checked = await ctx.connectors.get('mail.send')?.check?.(attempt);

  expect(checked).toStrictEqual({ kind: 'not_found' });
});

test('it records a send that the host holds, though the mail it answered was forgotten since', async () => {
  const ctx = await setupTest();

  const received = await ctx.receive({
    from: 'hello@library.example.org',
    subject: 'Your loan',
    text: 'Your loan is due.',
    messageID: 'loan-1@library.example.org',
  });

  const attempt = await ctx.queueSend('mail.reply', {
    message: received.shortID,
    text: 'Thank you, I will return it.',
  });

  const mail = buildOutgoingMail({
    messageID: `${attempt.actionID}@nixie.example.org`,
    from: 'assistant@nixie.example.org',
    to: ['hello@library.example.org'],
    subject: 'Re: Your loan',
    text: 'Thank you, I will return it.',
    references: ['loan-1@library.example.org'],
    files: [],
    sentAt: ctx.clock.now(),
  });

  invariant(mail !== null, 'the draft is valid');

  await ctx.host.send(mail);
  await ctx.forget(received.shortID);

  const checked = await ctx.connectors.get('mail.reply')?.check?.(attempt);
  const rules = await ctx.readRules();

  expect(checked).toMatchObject({ kind: 'found', result: { thread: received.threadShortID } });
  expect(rules.map((rule) => rule.match)).toStrictEqual([{ thread: received.threadShortID }]);
});

test('it refuses a reply to a mail whose sender address cannot go in a header', async () => {
  const ctx = await setupTest();

  const received = await ctx.receive({
    from: 'helloŁ@library.example.org',
    subject: 'Your loan',
    text: 'Your loan is due.',
  });

  const attempt = await ctx.queueSend('mail.reply', {
    message: received.shortID,
    text: 'Thank you.',
  });

  const response = await ctx.connectors.get('mail.reply')?.run(attempt);

  expect(response).toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('BAD_ADDRESS'),
  });

  expect(ctx.host.readSent()).toStrictEqual([]);
});

test('it joins a reply that reaches the host during the send to the sent mail, and wakes its sender once', async () => {
  const ctx = await setupTest();

  const seen = { hints: 0, reads: 0 };

  // the generator resumes after the source has handled the hint that the reply gave it
  const host: MailHost = {
    ...ctx.host,
    readChanges: (cursor) => {
      seen.reads += 1;

      return ctx.host.readChanges(cursor);
    },
    watch: async function* watch(signal: AbortSignal) {
      for await (const hint of ctx.host.watch?.(signal) ?? []) {
        yield hint;
        seen.hints += 1;
      }
    },
  };

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  const connectors = buildMailConnectors(ctx.context, host);

  const received = await ctx.receive({
    from: 'hello@library.example.org',
    subject: 'Your loan',
    text: 'Your loan is due.',
    messageID: 'loan-1@library.example.org',
  });

  const attempt = await ctx.queueSend('mail.reply', {
    message: received.shortID,
    text: 'Thank you, I will return it.',
    replyWake: '1d',
  });

  const barrier = ctx.host.replyDuringNextSend(() => ({
    from: 'hello@library.example.org',
    subject: 'Re: Your loan',
    text: 'You are welcome.',
    references: [`${attempt.actionID}@nixie.example.org`],
  }));

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  const readsBeforeSend = seen.reads;
  const running = connectors.get('mail.reply')?.run(attempt);

  await waitFor(() => {
    expect(seen.hints).toBe(1);
  });

  // the hint ended the source's wait, so the source now needs the host that the send holds
  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(seen.reads).toBe(readsBeforeSend);

  barrier.release();

  await running;

  const wakes = await waitFor(async () => {
    const records = await readRecords(ctx.tasks.log, {
      afterSequence: 0,
      kinds: ['trigger.mail_woke'],
    });

    expect(records).toHaveLength(1);

    return records;
  });

  const page = await readMailPage(ctx.context, { limit: 10 });

  expect(page.mails.map((entry) => [entry.subject, entry.thread])).toStrictEqual([
    ['Re: Your loan', received.threadShortID],
    ['Your loan', received.threadShortID],
  ]);

  expect(wakes[0]?.record.thread).toBe('conversation');
});

test('it stores the sent mail and its reply rule before the source reads a reply, when the host takes the mail and then throws', async () => {
  const ctx = await setupTest();

  const seen = { hints: 0, reads: 0 };

  // the generator resumes after the source has handled the hint that the reply gave it
  const host: MailHost = {
    ...ctx.host,
    readChanges: (cursor) => {
      seen.reads += 1;

      return ctx.host.readChanges(cursor);
    },
    watch: async function* watch(signal: AbortSignal) {
      for await (const hint of ctx.host.watch?.(signal) ?? []) {
        yield hint;
        seen.hints += 1;
      }
    },
  };

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  const connectors = buildMailConnectors(ctx.context, host);

  const received = await ctx.receive({
    from: 'hello@library.example.org',
    subject: 'Your loan',
    text: 'Your loan is due.',
    messageID: 'loan-1@library.example.org',
  });

  const attempt = await ctx.queueSend('mail.reply', {
    message: received.shortID,
    text: 'Thank you, I will return it.',
    replyWake: '1d',
  });

  const barrier = ctx.host.replyDuringNextSend(() => ({
    from: 'hello@library.example.org',
    subject: 'Re: Your loan',
    text: 'You are welcome.',
    references: [`${attempt.actionID}@nixie.example.org`],
  }));

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  const readsBeforeSend = seen.reads;
  const running = connectors.get('mail.reply')?.run(attempt);

  await waitFor(() => {
    expect(seen.hints).toBe(1);
  });

  // the hint ended the source's wait, so the source now needs the host that the send holds
  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(seen.reads).toBe(readsBeforeSend);

  barrier.release(new Error('the host dropped the connection'));

  expect(running).rejects.toThrow('the host dropped the connection');

  const wakes = await waitFor(async () => {
    const records = await readRecords(ctx.tasks.log, {
      afterSequence: 0,
      kinds: ['trigger.mail_woke'],
    });

    expect(records).toHaveLength(1);

    return records;
  });

  const page = await readMailPage(ctx.context, { limit: 10 });

  expect(page.mails.map((entry) => [entry.subject, entry.thread])).toStrictEqual([
    ['Re: Your loan', received.threadShortID],
    ['Your loan', received.threadShortID],
  ]);

  expect(wakes[0]?.record.thread).toBe('conversation');
});

test('it sends the files of the thread as attachments, and records each by name and size', async () => {
  const ctx = await setupTest();

  const file = ctx.files.addFile({
    thread: 'conversation',
    name: 'plan.txt',
    content: new Uint8Array(Buffer.from('The plan.')),
  });

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'Plan',
    text: 'See the plan.',
    files: [file],
  });

  const response = await ctx.connectors.get('mail.send')?.run(attempt);

  const [sent] = ctx.host.readSent();
  const parsed = parseMail(sent?.raw ?? new Uint8Array());

  const opened = await ctx.callTool('mail.read', {
    message: response?.kind === 'success' ? response.result['message'] : '',
  });

  expect(response).toMatchObject({ kind: 'success' });
  expect(parsed.text).toBe('See the plan.');
  expect(parsed.attachments).toStrictEqual([{ name: 'plan.txt', bytes: 9 }]);
  expect(Buffer.from(parsed.attachmentContents[0] ?? []).toString('utf8')).toBe('The plan.');

  expect(opened).toMatchObject({
    status: 'ok',
    record: { attachments: [{ attachment: 1, name: 'plan.txt', bytes: 9 }] },
  });
});

test('it refuses a send whose file belongs to another thread, and sends nothing', async () => {
  const ctx = await setupTest();

  const file = ctx.files.addFile({
    thread: 'task-9',
    name: 'plan.txt',
    content: new Uint8Array(Buffer.from('The plan.')),
  });

  const attempt = await ctx.queueSend('mail.send', {
    to: ['hello@library.example.org'],
    subject: 'Plan',
    text: 'See the plan.',
    files: [file],
  });

  const response = await ctx.connectors.get('mail.send')?.run(attempt);

  expect(response).toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('UNKNOWN_FILE'),
  });

  expect(ctx.host.readSent()).toStrictEqual([]);
});
