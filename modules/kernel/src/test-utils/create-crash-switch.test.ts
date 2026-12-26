import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from './start-test-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

interface SortRound {
  readonly host: string;
  readonly atMs: number;
  readonly signal: AbortSignal;

  // Appends one event in a write of its own, then runs the given code inside that write.
  readonly write: (kind: 'post.noted' | 'post.backed-off', inside?: () => void) => Promise<void>;
}

// What the feature's code does at each point, and what the world outside the process saw.
interface Outside {
  attempt: (signal: AbortSignal) => Promise<void>;
  onRecord: () => void;
  onNote: (afterCommit: (hook: () => void) => void) => void;
  sort: (round: SortRound) => Promise<void>;
  attempts: number;
  readonly seen: string[];
}

function setupTest() {
  const outside: Outside = {
    attempt: () => Promise.resolve(),
    onRecord: () => {},
    onNote: () => {},
    sort: () => Promise.resolve(),
    attempts: 0,
    seen: [],
  };

  // Each call defines the feature again, as a new process does.
  const buildPost = (host: string) => {
    const kit = defineFeature<Record<string, never>>()({
      name: 'post',
      subjects: { letter: { shortIDPrefix: 'ltr', forget: 'plain' } },
      migrations: [],
    });

    return kit.feature({
      operations: {
        'post.note': kit.operation({
          description: 'Notes a letter.',
          input: z.object({}),
          output: z.null(),
          impact: () => ({
            changesData: true,
            undoable: true,
            destinations: [],
            widensAccess: false,
          }),
          describe: () => ({ sentence: 'Note a letter.', fields: [] }),
          apply: async (tx) => {
            await tx.append({ kind: 'post.noted', subject: tx.newSubject('post.letter') });

            outside.onNote(tx.afterCommit);

            await tx.append({ kind: 'post.noted', subject: tx.newSubject('post.letter') });

            return done(null);
          },
        }),
        'post.mail': kit.operation({
          description: 'Mails a letter.',
          input: z.object({}),
          output: z.null(),
          impact: () => ({
            changesData: true,
            undoable: false,
            destinations: [{ kind: 'host', id: 'mail.test' }],
            widensAccess: false,
            uses: [],
            price: 0,
          }),
          describe: () => ({ sentence: 'Mail a letter.', fields: [] }),
          apply: (tx) => tx.send({}),
          send: {
            intent: z.object({}),
            retry: { kind: 'never' },
            attempt: async (_intent, context) => {
              outside.attempts += 1;

              await outside.attempt(context.signal);

              return null;
            },
            record: async (tx) => {
              await tx.append({ kind: 'post.mailed', subject: tx.newSubject('post.letter') });

              outside.onRecord();
            },
          },
        }),
      },
      projections: [
        kit.projection({
          name: 'letters',
          version: 1,
          kinds: ['post.noted', 'post.mailed', 'post.backed-off'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
      workers: [
        kit.worker({
          name: 'sort',
          everyMs: 60_000,
          work: (context) =>
            outside.sort({
              host,
              atMs: context.atMs,
              signal: context.signal,
              write: (kind, inside) =>
                context.write(async (tx) => {
                  await tx.append({ kind, subject: tx.newSubject('post.letter') });

                  inside?.();
                }),
            }),
        }),
      ],
    });
  };

  return { outside, buildPost };
}

test('it keeps nothing of a send outcome it cut, and the next host asks about the send', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  ctx.outside.onRecord = () => {
    next.resolve(first.crash([ctx.buildPost('second')]));
  };

  await first.capability().act('post.mail', {});

  const second = await next.promise;
  const listed = await second.capability().act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', 'the questions read');

  expect({
    asked: listed.value.map((question) => question.reason.kind),
    mailed: await second.readKindPayloads('post.mailed'),
    attempts: ctx.outside.attempts,
  }).toStrictEqual({ asked: ['unknown-send'], mailed: [], attempts: 1 });
});

test('it aborts no attempt it cut before the attempt answers, and keeps nothing the attempt does later', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const answered = Promise.withResolvers<undefined>();

  ctx.outside.attempt = async (signal) => {
    signal.addEventListener('abort', () => {
      ctx.outside.seen.push('abort');
    });

    await answered.promise;

    ctx.outside.seen.push('answer');
  };

  await first.capability().act('post.mail', {});

  await waitFor(() => {
    expect(ctx.outside.attempts).toBe(1);
  });

  const second = await first.crash([ctx.buildPost('second')]);

  answered.resolve(undefined);
  second.clock.advance(600_000);

  await waitForQuiet();

  expect({
    seen: ctx.outside.seen,
    mailed: await second.readKindPayloads('post.mailed'),
  }).toStrictEqual({ seen: ['answer', 'abort'], mailed: [] });
});

test("it keeps none of a write that the feature's own code crashed in, and runs none of its hooks", async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  ctx.outside.onNote = (afterCommit) => {
    afterCommit(() => {
      ctx.outside.seen.push('commit');
    });

    next.resolve(first.crash([ctx.buildPost('second')]));
  };

  void first.capability().act('post.note', {});

  const second = await next.promise;

  expect({
    noted: await second.readKindPayloads('post.noted'),
    seen: ctx.outside.seen,
  }).toStrictEqual({ noted: [], seen: [] });
});

test("it keeps none of a crash inside the test host's own write", async () => {
  const ctx = setupTest();
  const post = ctx.buildPost('first');

  const first = await startTestHost({ features: [post] });

  const next = Promise.withResolvers<typeof first>();

  void first.write(post, async (tx) => {
    await tx.append({ kind: 'post.noted', subject: tx.newSubject('post.letter') });

    next.resolve(first.crash([ctx.buildPost('second')]));
  });

  const second = await next.promise;
  const payloads = await second.readKindPayloads('post.noted');

  expect(payloads).toStrictEqual([]);
});

test('it keeps all of a write that committed right before the crash', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  ctx.outside.onNote = (afterCommit) => {
    afterCommit(() => {
      next.resolve(first.crash([ctx.buildPost('second')]));
    });
  };

  void first.capability().act('post.note', {});

  const second = await next.promise;
  const payloads = await second.readKindPayloads('post.noted');

  expect(payloads).toHaveLength(2);
});

test("it runs none of the caller's code after a write that committed right before the crash", async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  ctx.outside.onNote = (afterCommit) => {
    afterCommit(() => {
      next.resolve(first.crash([ctx.buildPost('second')]));
    });
  };

  void (async () => {
    await first.capability().act('post.note', {});

    ctx.outside.seen.push('caller');
  })();

  await next.promise;
  await waitForQuiet();

  expect(ctx.outside.seen).toStrictEqual([]);
});

test('it keeps none of a write that has done its work but not committed', async () => {
  const ctx = setupTest();
  const post = ctx.buildPost('first');

  const first = await startTestHost({ features: [post] });

  const next = Promise.withResolvers<typeof first>();

  void first.write(post, async (tx) => {
    await tx.append({ kind: 'post.noted', subject: tx.newSubject('post.letter') });

    tx.afterCommit(() => {
      ctx.outside.seen.push('commit');
    });

    // Three promise steps on, the write's work has ended and its commit has not begun.
    queueMicrotask(() => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          next.resolve(first.crash([ctx.buildPost('second')]));
        });
      });
    });
  });

  const second = await next.promise;

  expect({
    noted: await second.readKindPayloads('post.noted'),
    seen: ctx.outside.seen,
  }).toStrictEqual({ noted: [], seen: [] });
});

test('it runs no hook after the one that crashed', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  ctx.outside.onNote = (afterCommit) => {
    afterCommit(() => {
      next.resolve(first.crash([ctx.buildPost('second')]));
    });

    afterCommit(() => {
      ctx.outside.seen.push('later hook');
    });
  };

  void first.capability().act('post.note', {});

  await next.promise;

  expect(ctx.outside.seen).toStrictEqual([]);
});

test('it aborts no write that waits when the crash comes', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  const next = Promise.withResolvers<typeof first>();

  void first.store.withWriteTransaction((tx) => {
    tx.signal.addEventListener('abort', () => {
      ctx.outside.seen.push('abort');
    });

    next.resolve(first.crash([ctx.buildPost('second')]));

    return new Promise(() => {});
  });

  await next.promise;
  await waitForQuiet();

  expect(ctx.outside.seen).toStrictEqual([]);
});

test('it starts the next host while a read of the crashed one never ends', async () => {
  const ctx = setupTest();
  const post = ctx.buildPost('first');

  const first = await startTestHost({ features: [post] });

  const next = Promise.withResolvers<typeof first>();

  void first.read(post, () => {
    next.resolve(first.crash([ctx.buildPost('second')]));

    return new Promise(() => {});
  });

  const second = await next.promise;
  const noted = await second.capability().act('post.note', {});

  expect(noted).toMatchObject({ kind: 'done' });
});

test('it never runs a write that waited behind the one it cut', async () => {
  const ctx = setupTest();
  const post = ctx.buildPost('first');

  const first = await startTestHost({ features: [post] });

  const next = Promise.withResolvers<typeof first>();

  void first.write(post, () => {
    next.resolve(first.crash([ctx.buildPost('second')]));

    return Promise.resolve();
  });

  void first.write(post, () => {
    ctx.outside.seen.push('waiting write');

    return Promise.resolve();
  });

  await next.promise;
  await waitForQuiet();

  expect(ctx.outside.seen).toStrictEqual([]);
});

test('it starts the next host after a crash inside a read', async () => {
  const ctx = setupTest();
  const post = ctx.buildPost('first');

  const first = await startTestHost({ features: [post] });

  const next = Promise.withResolvers<typeof first>();

  void first.read(post, () => {
    next.resolve(first.crash([ctx.buildPost('second')]));

    return Promise.resolve();
  });

  const second = await next.promise;
  const noted = await second.capability().act('post.note', {});

  expect(noted).toMatchObject({ kind: 'done' });
});

test('it leaves no back-off or failure record of a worker that fails because of the crash', async () => {
  const ctx = setupTest();
  const next = Promise.withResolvers<typeof first>();

  ctx.outside.sort = async (round) => {
    if (round.host !== 'first' || round.atMs === 0) {
      return;
    }

    try {
      await round.write('post.noted', () => {
        next.resolve(first.crash([ctx.buildPost('second')]));
        throw new Error('the process died');
      });
    } catch (error) {
      ctx.outside.seen.push('caught');

      await round.write('post.backed-off');

      throw error;
    }
  };

  const first = await startTestHost({ features: [ctx.buildPost('first')], workers: 'running' });

  await waitForQuiet();

  first.clock.advance(60_000);

  const second = await next.promise;

  await waitForQuiet();

  expect({
    seen: ctx.outside.seen,
    noted: await second.readKindPayloads('post.noted'),
    backedOff: await second.readKindPayloads('post.backed-off'),
    failed: await second.readKindPayloads('kernel.worker-failed'),
  }).toStrictEqual({ seen: [], noted: [], backedOff: [], failed: [] });
});

test('it records no failure of a worker that throws outside a write after the crash', async () => {
  const ctx = setupTest();
  const next = Promise.withResolvers<typeof first>();

  ctx.outside.sort = (round) => {
    if (round.host !== 'first' || round.atMs === 0) {
      return Promise.resolve();
    }

    next.resolve(first.crash([ctx.buildPost('second')]));

    return Promise.reject(new Error('the process died'));
  };

  const first = await startTestHost({ features: [ctx.buildPost('first')], workers: 'running' });

  await waitForQuiet();

  first.clock.advance(60_000);

  const second = await next.promise;

  await waitForQuiet();

  const payloads = await second.readKindPayloads('kernel.worker-failed');

  expect(payloads).toStrictEqual([]);
});

test('it leaves each call to the crashed host unanswered', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  await first.crash([ctx.buildPost('second')]);

  const settle = async (name: string, call: Promise<unknown>): Promise<void> => {
    await Promise.allSettled([call]);

    ctx.outside.seen.push(name);
  };

  void settle('act', first.capability().act('post.note', {}));

  void settle(
    'port',
    first.host.writePorts(() => Promise.resolve()),
  );

  void settle('read', first.host.readHeadSeq());

  void settle(
    'store read',
    first.store.withReadTransaction(() => Promise.resolve()),
  );

  void settle(
    'store write',
    first.store.withWriteTransaction(() => Promise.resolve()),
  );

  await waitForQuiet();

  expect(ctx.outside.seen).toStrictEqual([]);
});

test('it never wakes a worker of the crashed host when the clock moves', async () => {
  const ctx = setupTest();

  ctx.outside.sort = (round) => {
    ctx.outside.seen.push(round.host);

    return Promise.resolve();
  };

  const first = await startTestHost({ features: [ctx.buildPost('first')], workers: 'running' });

  await waitForQuiet();

  const second = await first.crash([ctx.buildPost('second')]);

  await waitForQuiet();

  second.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.outside.seen).toStrictEqual(['first', 'second', 'second']);
});

test('it keeps what each host committed across two crashes in a row', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  await first.capability().act('post.note', {});

  const second = await first.crash([ctx.buildPost('second')]);

  await second.capability().act('post.note', {});

  const third = await second.crash([ctx.buildPost('third')]);
  const payloads = await third.readKindPayloads('post.noted');

  expect(payloads).toHaveLength(4);
});

test('it keeps what each host committed across a restart and then a crash', async () => {
  const ctx = setupTest();

  const first = await startTestHost({ features: [ctx.buildPost('first')] });

  await first.capability().act('post.note', {});

  const second = await first.restart([ctx.buildPost('second')]);

  await second.capability().act('post.note', {});

  const third = await second.crash([ctx.buildPost('third')]);
  const payloads = await third.readKindPayloads('post.noted');

  expect(payloads).toHaveLength(4);
});

test('it leaves the crashed host alone when the test ends, and stops the one after it', async () => {
  const ctx = setupTest();

  ctx.outside.sort = (round) => {
    round.signal.addEventListener('abort', () => {
      ctx.outside.seen.push(round.host);
    });

    return new Promise((resolve) => {
      round.signal.addEventListener('abort', () => {
        resolve();
      });
    });
  };

  const first = await startTestHost({ features: [ctx.buildPost('first')], workers: 'running' });

  // Registered after the test host's own clean-up, so it runs once that has stopped every host.
  onTestFinished(() => {
    expect(ctx.outside.seen).toStrictEqual(['second']);
  });

  // Left without an await, so the test ends while the next host still starts.
  void first.crash([ctx.buildPost('second')]);
});
