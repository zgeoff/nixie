import { expect, onTestFinished, test } from 'bun:test';
import { assemble } from './assemble.ts';
import { feature } from './feature.ts';
import { host } from './host.ts';

test('it closes every resource in reverse order of opening when stopped', async () => {
  const log: string[] = [];

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));
    await life.take(() => ({ close: () => void log.push('close speech') }));
    await life.take(() => ({ close: () => void log.push('close harness') }));

    return 'started';
  });

  await server.ready;

  const report = await server.stop();

  expect({ report, log }).toStrictEqual({
    report: { ok: true, cleanupErrors: [] },
    log: ['close harness', 'close speech', 'close store'],
  });
});

test('it returns the same completion promise when stop is called twice', async () => {
  const log: string[] = [];

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));
  });

  await server.ready;

  const first = server.stop();
  const second = server.stop();

  expect(second).toBe(first);

  await first;

  expect(log).toStrictEqual(['close store']);
});

test('it closes a late acquisition before storage when stop arrives during the open', async () => {
  const log: string[] = [];
  const opening = Promise.withResolvers<void>();
  const speech = Promise.withResolvers<{ close: () => void }>();

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    await life.take(() => {
      opening.resolve();

      return speech.promise;
    });
  });

  const startup = Promise.allSettled([server.ready]);

  await opening.promise;

  const stopping = server.stop();

  // an early close of storage would land in the log during this turn of the event loop
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  log.push('speech opened');
  speech.resolve({ close: () => void log.push('close speech') });

  const report = await stopping;
  const settled = await startup;

  expect({ settled, report, log }).toStrictEqual({
    settled: [{ status: 'rejected', reason: expect.anything() }],
    report: { ok: true, cleanupErrors: [] },
    log: ['speech opened', 'close speech', 'close store'],
  });
});

test('it closes each resource once when stop is called twice while an open completes late', async () => {
  const log: string[] = [];
  const opening = Promise.withResolvers<void>();
  const speech = Promise.withResolvers<{ close: () => void }>();

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    await life.take(() => {
      opening.resolve();

      return speech.promise;
    });
  });

  await opening.promise;

  const first = server.stop();
  const second = server.stop();

  speech.resolve({ close: () => void log.push('close speech') });

  await Promise.allSettled([server.ready, first]);

  expect({ same: second === first, log }).toStrictEqual({
    same: true,
    log: ['close speech', 'close store'],
  });
});

test('it waits for admitted work and aborts its signal before closing storage', async () => {
  const log: string[] = [];
  const work = Promise.withResolvers<void>();

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    return life;
  });

  const life = await server.ready;

  const admitted = life.run(async (signal) => {
    await work.promise;

    log.push(`work finished, aborted ${String(signal.aborted)}`);

    return 'answered';
  });

  const stopping = server.stop();

  log.push('stop requested');
  work.resolve();

  await stopping;

  const result = await admitted;

  expect({ result, log }).toStrictEqual({
    result: 'answered',
    log: ['stop requested', 'work finished, aborted true', 'close store'],
  });
});

test('it refuses new work once stopping has begun', async () => {
  const log: string[] = [];
  const server = host((life) => Promise.resolve(life));

  const life = await server.ready;

  const stopping = server.stop();

  const refused = life.run(() => {
    log.push('work started');

    return Promise.resolve();
  });

  expect(refused).rejects.toThrow();

  await stopping;

  expect(log).toStrictEqual([]);
});

test('it closes what opened without a stop call when startup fails after speech opens', () => {
  const log: string[] = [];

  const startupError = new Error('harness refused to listen');

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));
    await life.take(() => ({ close: () => void log.push('close speech') }));

    throw startupError;
  });

  expect(server.ready).rejects.toBe(startupError);
  expect(log).toStrictEqual(['close speech', 'close store']);
});

test('it reports the startup error from stop after startup fails', async () => {
  const startupError = new Error('harness refused to listen');

  const server = host(async (life) => {
    await life.take(() => ({ close: () => null }));

    throw startupError;
  });

  await Promise.allSettled([server.ready]);

  const report = await server.stop();

  expect(report).toStrictEqual({ ok: false, startupError, cleanupErrors: [] });
});

test('it closes every other resource and reports the error when one cleanup throws', async () => {
  const log: string[] = [];

  const cleanupError = new Error('speech socket already gone');

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    await life.take(() => ({
      close: () => {
        throw cleanupError;
      },
    }));

    await life.take(() => ({ close: () => void log.push('close harness') }));
  });

  await server.ready;

  const report = await server.stop();

  expect({ report, log }).toStrictEqual({
    report: { ok: false, cleanupErrors: [cleanupError] },
    log: ['close harness', 'close store'],
  });
});

test('it reports the startup error and a cleanup error together', async () => {
  const startupError = new Error('harness refused to listen');
  const cleanupError = new Error('speech socket already gone');

  const server = host(async (life) => {
    await life.take(() => ({ close: () => null }));

    await life.take(() => ({
      close: () => {
        throw cleanupError;
      },
    }));

    throw startupError;
  });

  await Promise.allSettled([server.ready]);

  const report = await server.stop();

  expect(report).toStrictEqual({ ok: false, startupError, cleanupErrors: [cleanupError] });
});

test('it keeps a second server usable after the first one stops', async () => {
  const log: string[] = [];

  const first = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close first store') }));

    return life;
  });

  const second = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close second store') }));

    return life;
  });

  onTestFinished(() => second.stop());

  await first.ready;

  const secondLife = await second.ready;

  await first.stop();

  const result = await secondLife.run((signal) => Promise.resolve({ aborted: signal.aborted }));

  expect({ result, aborted: secondLife.signal.aborted, log }).toStrictEqual({
    result: { aborted: false },
    aborted: false,
    log: ['close first store'],
  });
});

test('it closes opened storage and rejects ready when assembly fails during startup', () => {
  const log: string[] = [];

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    const notebook = feature('notebook', 'Find notes', {});
    const other = feature('notebook', 'Other notes', {});

    return assemble({ policy: () => 'allow', features: [notebook, other] });
  });

  expect(server.ready).rejects.toThrow('assembled twice');
  expect(log).toStrictEqual(['close store']);
});

test('it reports an assembly failure during startup as the startup error', async () => {
  const server = host(async (life) => {
    await life.take(() => ({ close: () => null }));

    const reminders = feature('reminders', 'Set reminders', {}, { requires: ['notebook'] });

    return assemble({ policy: () => 'allow', features: [reminders] });
  });

  await Promise.allSettled([server.ready]);

  const report = await server.stop();

  expect(report).toStrictEqual({
    ok: false,
    startupError: expect.objectContaining({
      message: expect.stringContaining('requires notebook'),
    }),
    cleanupErrors: [],
  });
});

test('it gives a stop called from an abort listener the same promise and closes once', async () => {
  const log: string[] = [];
  const nested: Promise<unknown>[] = [];

  const server = host(async (life) => {
    await life.take(() => ({ close: () => void log.push('close store') }));

    life.signal.addEventListener('abort', () => {
      nested.push(server.stop());
    });
  });

  await server.ready;

  const first = server.stop();

  await first;

  expect({ same: nested[0] === first, log }).toStrictEqual({ same: true, log: ['close store'] });
});

test('it rejects ready when a stop begins while startup is still running', async () => {
  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const server = host(async (life) => {
    await life.take(() => ({ close: () => null }));

    reached.resolve();

    await gate.promise;

    return 'started';
  });

  await reached.promise;

  const stopping = server.stop();

  gate.resolve();

  await stopping;

  expect(server.ready).rejects.toMatchObject({ name: 'AbortError' });
});

test('it closes a resource still opening when startup fails beside it', async () => {
  const log: string[] = [];
  const opening = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();

  const server = host(async (life) => {
    const late = life.take(async () => {
      opening.resolve();

      await opened.promise;

      return { close: () => void log.push('close speech') };
    });

    const failing = Promise.reject(new Error('store unreachable'));

    await Promise.all([late, failing]);
  });

  await opening.promise;

  // the open finishes a task later, after the failed startup has begun its stop
  setTimeout(() => {
    opened.resolve();
  }, 0);

  await server.stop();

  expect(log).toStrictEqual(['close speech']);
});
