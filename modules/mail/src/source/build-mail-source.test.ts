import { expect, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { readInbox } from '@heynixie/tasks/inbox';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { startTriggerSources } from '@heynixie/triggers/source';
import { readTestTriggerRows } from '@heynixie/triggers/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { MailHostError } from '../host/mail-host-error';
import { readMailPage } from '../store/read-mail-page';
import {
  buildMemoryMailHost,
  matchOutsideText,
  startTestMail,
  startTestMailSource,
  testMailAddress,
} from '../test-utils';
import type { StartTestMailOptions } from '../test-utils';
import type { MailHost } from '../types';
import { buildMailSource } from './build-mail-source';

async function setupTest(options: StartTestMailOptions = {}) {
  const mail = await startTestMail(options);

  const taskSeed = buildTaskSeeder({ context: mail.tasks });

  await taskSeed.conversationStep();

  const readCursorCount = async () => {
    const cursorSchema = z.object({ count: z.int() });

    const rows = await readTestTriggerRows(mail);

    const cursor = rows.sources[0]?.cursor;

    return cursor === null || cursor === undefined
      ? null
      : cursorSchema.parse(JSON.parse(cursor)).count;
  };

  return {
    ...mail,
    taskSeed,
    startSource: () => startTestMailSource(mail),

    // the host is read again, as it is each poll interval
    poll: () => {
      mail.clock.advance(mail.context.settings.hostPollIntervalMs);
    },
    readStored: () => readMailPage(mail.context, { limit: 50 }),

    // the source commits its cursor with each batch it delivers, so a cursor at the count of the
    // host's mail means the source finished delivering that mail
    waitForCursor: (count: number) =>
      waitFor(async () => {
        const current = await readCursorCount();

        expect(current).toBe(count);
      }),
    readWakes: async () => {
      const records = await readRecords(mail.tasks.log, {
        afterSequence: 0,
        kinds: ['trigger.mail_woke'],
      });

      return records.map((entry) => entry.record);
    },
    readArrivals: async () => {
      const records = await readRecords(mail.tasks.log, {
        afterSequence: 0,
        kinds: ['trigger.mail_arrived'],
      });

      return records.map((entry) => entry.record);
    },
  };
}

test('it follows current addresses for a standing @owner rule and leaves the wake untrusted', async () => {
  const addresses = new Set(['first@orchard.example']);

  const ctx = await setupTest({ readOwnerEmails: () => Promise.resolve([...addresses]) });

  await ctx.startSource();
  await ctx.waitForCursor(0);

  ctx.host.deliver({ from: 'first@orchard.example', subject: 'Earlier note', text: 'Earlier.' });
  ctx.host.deliver({ from: 'other@orchard.example', subject: 'Unrelated', text: 'Elsewhere.' });
  ctx.poll();

  await ctx.waitForCursor(2);

  const rule = await ctx.callTool('mail.wake_set', { from: ['@owner'], window: '1m' });

  addresses.clear();
  addresses.add('SECOND@orchard.example');
  ctx.clock.advance(1000);
  ctx.host.deliver({ from: 'first@orchard.example', subject: 'Old address', text: 'Old.' });
  ctx.host.deliver({ from: 'second@orchard.example', subject: 'New address', text: 'New.' });
  ctx.poll();

  await ctx.waitForCursor(4);

  addresses.clear();
  ctx.clock.advance(60_000);
  ctx.host.deliver({ from: 'second@orchard.example', subject: 'Disconnected', text: 'Later.' });
  ctx.poll();

  await ctx.waitForCursor(5);

  const listed = await ctx.callTool('mail.wake_list', {});
  const wakes = await ctx.readWakes();
  const arrivals = await ctx.readArrivals();

  expect(rule).toMatchObject({
    status: 'ok',
    result: { expiresAt: null, recent: [{ subject: matchOutsideText('Earlier note') }] },
  });

  expect(listed).toMatchObject({
    result: { rules: [{ match: { from: ['@owner'] }, wake: 'conversation', expiresAt: null }] },
  });

  expect(arrivals).toHaveLength(1);

  expect(wakes).toMatchObject([
    {
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { rules: [{ match: { from: ['@owner'] } }] },
      erasable: { fields: { mails: [{ from: 'second@orchard.example', subject: 'New address' }] } },
    },
  ]);
});

test('it stores no mail that the host held before the source first started', async () => {
  const ctx = await setupTest();

  ctx.host.deliver({ from: 'hello@library.example.org', subject: 'Old news', text: 'Old.' });

  await ctx.startSource();
  await ctx.waitForCursor(1);

  ctx.host.deliver({ from: 'hello@library.example.org', subject: 'New news', text: 'New.' });
  ctx.poll();

  await ctx.waitForCursor(2);

  const stored = await ctx.readStored();

  expect(stored.mails.map((entry) => entry.subject)).toStrictEqual(['New news']);
});

test('it wakes nothing for a mail that no wake rule matches, though a rule on other mail is set', async () => {
  const ctx = await setupTest();

  await ctx.startSource();
  await ctx.waitForCursor(0);
  await ctx.callTool('mail.wake_set', { from: ['@school.example.org'], window: '1m' });

  ctx.clock.advance(1000);

  ctx.host.deliver({
    from: 'hello@library.example.org',
    subject: 'Your sign-in code',
    text: 'Your code is 482913.',
  });

  ctx.poll();

  await ctx.waitForCursor(1);

  const stored = await ctx.readStored();
  const wakes = await ctx.readWakes();
  const arrivals = await ctx.readArrivals();
  const inbox = await readInbox(ctx.tasks, 'conversation');
  const rows = await readTestTriggerRows(ctx);

  expect(stored.mails.map((entry) => entry.subject)).toStrictEqual(['Your sign-in code']);
  expect([wakes, arrivals, rows.held]).toStrictEqual([[], [], []]);
  expect(inbox.map((record) => record.kind)).not.toContain('trigger.mail_woke');
});

test('it wakes the conversation with a mail that a rule matches, and the assistant reads it', async () => {
  const ctx = await setupTest();

  await ctx.startSource();
  await ctx.waitForCursor(0);

  const rule = await ctx.callTool('mail.wake_set', {
    from: ['@library.example.org'],
    expires: '30m',
    window: '1m',
  });

  ctx.clock.advance(1000);

  ctx.host.deliver({
    from: 'Library <hello@library.example.org>',
    subject: 'Your sign-in code',
    text: 'Your code is 482913.',
  });

  ctx.poll();

  const wakes = await waitFor(async () => {
    const records = await ctx.readWakes();

    expect(records).toHaveLength(1);

    return records;
  });

  const listed = await ctx.callTool('mail.list', { unread: true });

  expect(rule.status).toBe('ok');
  expect(wakes[0]?.thread).toBe('conversation');
  expect(wakes[0]?.contentSource).toBe('untrusted');

  expect(wakes[0]?.erasable).toMatchObject({
    status: 'readable',
    fields: { mails: [{ from: 'hello@library.example.org', subject: 'Your sign-in code' }] },
  });

  expect(listed).toMatchObject({
    status: 'ok',
    result: {
      mails: [
        {
          from: matchOutsideText('hello@library.example.org'),
          subject: matchOutsideText('Your sign-in code'),
        },
      ],
    },
  });
});

test('it stores the mail of a host that started again, which the earlier cursor does not cover', async () => {
  const ctx = await setupTest();
  const first = await startTriggerSources([ctx.source], ctx.core);

  await ctx.waitForCursor(0);

  ctx.host.deliver({ from: 'hello@library.example.org', subject: 'First', text: 'First.' });

  await ctx.waitForCursor(1);
  await first.stop();

  const restarted = buildMemoryMailHost({ address: testMailAddress, now: () => ctx.clock.now() });

  const sources = await startTriggerSources([buildMailSource(ctx.context, restarted)], ctx.core);

  onTestFinished(() => sources.stop());

  await ctx.waitForCursor(0);

  restarted.deliver({ from: 'hello@library.example.org', subject: 'Second', text: 'Second.' });

  const stored = await waitFor(async () => {
    ctx.poll();

    const page = await ctx.readStored();

    expect(page.mails).toHaveLength(2);

    return page;
  });

  expect(stored.mails.map((entry) => entry.subject)).toStrictEqual(['Second', 'First']);
});

test('it waits a minute after a first failed read that names no retry time, then doubles the wait', async () => {
  const ctx = await setupTest();

  for (const attempt of [1, 2, 3]) {
    ctx.host.failNextRead(`the host refused read ${String(attempt)}`);
  }

  await ctx.startSource();

  const failed = await waitFor(() => {
    ctx.clock.advance(60_000);

    const entries = ctx.logged.filter((entry) => entry.event === 'mail.host_read_failed');

    expect(entries).toHaveLength(3);

    return entries;
  });

  expect(
    failed.map((entry) => z.object({ retryInMs: z.number() }).parse(entry.fields)),
  ).toStrictEqual([{ retryInMs: 60_000 }, { retryInMs: 120_000 }, { retryInMs: 240_000 }]);
});

test('it keeps the wait that a failed read set, though the host gives hints during it', async () => {
  const ctx = await setupTest();

  const handled = { hints: 0, reads: 0 };

  // the generator resumes after the source has handled the hint it was given
  const host: MailHost = {
    ...ctx.host,
    readChanges: (cursor) => {
      handled.reads += 1;

      return ctx.host.readChanges(cursor);
    },
    watch: async function* watch(signal: AbortSignal) {
      for await (const hint of ctx.host.watch?.(signal) ?? []) {
        yield hint;
        handled.hints += 1;
      }
    },
  };

  ctx.host.failNextRead('the host is busy', 1000);
  ctx.host.failNextRead('the host is still busy', 5000);

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  await waitFor(() => {
    const failed = ctx.logged.filter((entry) => entry.event === 'mail.host_read_failed');

    expect(failed).toHaveLength(1);
  });

  const failedAtMs = ctx.clock.now();

  await waitFor(() => {
    expect(ctx.clock.readNextDueMs()).toBe(failedAtMs + 1000);
  });

  ctx.host.deliver({ from: 'hello@library.example.org', subject: 'Hint', text: 'Hello.' });

  await waitFor(() => {
    expect(handled.hints).toBe(1);
  });

  expect(handled.reads).toBe(1);

  ctx.clock.advance(1000);

  const failed = await waitFor(() => {
    const entries = ctx.logged.filter((entry) => entry.event === 'mail.host_read_failed');

    expect(entries).toHaveLength(2);
    expect(ctx.clock.readNextDueMs()).toBe(failedAtMs + 1000 + 5000);

    return entries;
  });

  expect(
    failed.map((entry) => z.object({ retryInMs: z.number() }).parse(entry.fields)),
  ).toStrictEqual([{ retryInMs: 1000 }, { retryInMs: 5000 }]);
});

test('it waits the time that the host names when its first state read fails', async () => {
  const ctx = await setupTest();

  const host: MailHost = {
    ...ctx.host,
    begin: () => Promise.reject(new MailHostError('the host is busy', { afterMs: 90_000 })),
  };

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  const failed = await waitFor(() => {
    const entries = ctx.logged.filter((entry) => entry.event === 'mail.source_failed');

    expect(entries).toHaveLength(1);

    return entries;
  });

  expect(failed.map((entry) => z.object({ failures: z.int() }).parse(entry.fields))).toStrictEqual([
    { failures: 1 },
  ]);

  expect(ctx.clock.readNextDueMs()).toBe(ctx.clock.now() + 90_000);
});

test('it reports itself unhealthy after 3 failed reads in a row', async () => {
  const ctx = await setupTest();

  for (const attempt of [1, 2, 3]) {
    ctx.host.failNextRead(`the host refused read ${String(attempt)}`, 1000);
  }

  await ctx.startSource();

  await waitFor(() => {
    const failed = ctx.logged.filter((entry) => entry.event === 'mail.host_read_failed');

    expect(failed).toHaveLength(1);
  });

  ctx.clock.advance(1000);

  await waitFor(() => {
    const failed = ctx.logged.filter((entry) => entry.event === 'mail.host_read_failed');

    expect(failed).toHaveLength(2);
  });

  ctx.clock.advance(1000);

  const health = await waitFor(() => {
    const changes = ctx.logged.filter((entry) => entry.event === 'trigger_source.health');

    expect(changes.map((change) => change.fields)).toStrictEqual([
      { source: 'mail', health: 'unhealthy' },
    ]);

    return changes;
  });

  expect(health).toHaveLength(1);
});

test('it reads the host at once when the host gives a hint', async () => {
  const ctx = await setupTest();

  await ctx.startSource();

  await waitFor(() => {
    expect(ctx.clock.readNextDueMs()).toBe(
      ctx.clock.now() + ctx.context.settings.hostPollIntervalMs,
    );
  });

  ctx.host.deliver({ from: 'hello@library.example.org', subject: 'Hint', text: 'Hello.' });

  const stored = await waitFor(async () => {
    const page = await ctx.readStored();

    expect(page.mails).toHaveLength(1);

    return page;
  });

  expect(stored.mails).toHaveLength(1);
});

test('it reads the host again at once for a hint that came while it read the host', async () => {
  const ctx = await setupTest();

  const arrivals = [
    () => ctx.host.deliver({ from: 'hello@library.example.org', subject: 'Late', text: 'Hi.' }),
  ];

  // the mail lands after the host answered the read, so only the hint it gives can bring it in
  const host: MailHost = {
    ...ctx.host,
    readChanges: async (cursor) => {
      const changes = await ctx.host.readChanges(cursor);

      arrivals.shift()?.();

      return changes;
    },
  };

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  const stored = await waitFor(async () => {
    const page = await ctx.readStored();

    expect(page.mails).toHaveLength(1);

    return page;
  });

  expect(stored.mails.map((entry) => entry.subject)).toStrictEqual(['Late']);
});

test('it reads the host once for a hint that came before its read began', async () => {
  const ctx = await setupTest();

  const handled = { reads: 0 };

  const arrivals = [
    () => ctx.host.deliver({ from: 'hello@library.example.org', subject: 'Early', text: 'Hi.' }),
  ];

  // the mail lands after the source took its starting count, and before its first read
  const host: MailHost = {
    ...ctx.host,
    begin: async () => {
      const begun = await ctx.host.begin();

      arrivals.shift()?.();

      return begun;
    },
    readChanges: (cursor) => {
      handled.reads += 1;

      return ctx.host.readChanges(cursor);
    },
  };

  const sources = await startTriggerSources([buildMailSource(ctx.context, host)], ctx.core);

  onTestFinished(() => sources.stop());

  await waitFor(() => {
    expect(ctx.clock.readNextDueMs()).toBe(
      ctx.clock.now() + ctx.context.settings.hostPollIntervalMs,
    );
  });

  const stored = await ctx.readStored();

  expect([handled.reads, stored.mails.map((entry) => entry.subject)]).toStrictEqual([1, ['Early']]);
});
