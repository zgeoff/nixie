import { expect, onTestFinished, test } from 'bun:test';
import { basename } from 'node:path';
import { readMainNamedThreads } from './read-main-named-threads';

test.skipIf(process.platform !== 'linux')('it lists the main thread', async () => {
  const threads = await readMainNamedThreads();

  expect(threads.has(String(process.pid))).toBeTrue();
});

test.skipIf(process.platform !== 'linux')('it leaves out the thread of a worker', async () => {
  // Linux names the thread that reads this link, as <process>/task/<thread>
  const worker = new Worker(
    'data:text/javascript,import { readlinkSync } from "node:fs"; postMessage(readlinkSync("/proc/thread-self"))',
  );

  onTestFinished(() => worker.terminate());

  const link = Promise.withResolvers<string>();

  worker.addEventListener('message', (event) => link.resolve(String(event.data)), { once: true });

  const path = await link.promise;
  const threads = await readMainNamedThreads();

  expect(path).toMatch(new RegExp(`^${process.pid}/task/\\d+$`, 'u'));
  expect(threads.has(basename(path))).toBeFalse();
});
