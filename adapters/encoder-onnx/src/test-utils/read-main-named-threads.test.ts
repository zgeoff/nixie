import { expect, onTestFinished, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { readMainNamedThreads } from './read-main-named-threads';

test.skipIf(process.platform !== 'linux')('it lists the main thread', async () => {
  const mainNamedThreads = await readMainNamedThreads();

  expect(mainNamedThreads.has(String(process.pid))).toBeTrue();
});

test.skipIf(process.platform !== 'linux')('it leaves out the thread of a live worker', async () => {
  // Linux resolves this link to <process>/task/<thread>, and the timer keeps the worker alive
  const worker = new Worker(
    'data:text/javascript,import { readlinkSync } from "node:fs"; setInterval(() => {}, 1000); postMessage(readlinkSync("/proc/thread-self"))',
  );

  onTestFinished(() => {
    worker.terminate();
  });

  const workerThread = Promise.withResolvers<string>();

  worker.addEventListener(
    'message',
    (event) => {
      workerThread.resolve(basename(String(event.data)));
    },
    { once: true },
  );

  const workerThreadID = await workerThread.promise;
  const mainNamedThreads = await readMainNamedThreads();
  const liveThreads = await readdir('/proc/self/task');

  expect(liveThreads).toContain(workerThreadID);
  expect(mainNamedThreads.has(workerThreadID)).toBeFalse();
});
