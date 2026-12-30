import { expect, test } from 'bun:test';
import { startServiceWorker } from './start-service-worker.ts';

test('it opens the link of a tapped notice in a window that the worker controls', async () => {
  const worker = await startServiceWorker([
    { name: 'garden', url: 'https://nixie.example.test/', isControlled: true },
  ]);

  await worker.tapNotice('https://nixie.example.test/approvals');

  expect(worker.steps).toStrictEqual([
    'close notice',
    'navigate garden to https://nixie.example.test/approvals',
    'focus garden',
  ]);
});

test('it opens a new window when a forced reload left the only window uncontrolled', async () => {
  const worker = await startServiceWorker([
    { name: 'garden', url: 'https://nixie.example.test/', isControlled: false },
  ]);

  await worker.tapNotice('https://nixie.example.test/approvals');

  expect(worker.steps).toStrictEqual(['close notice', 'open https://nixie.example.test/approvals']);
});

test('it passes over an uncontrolled window for a controlled one behind it', async () => {
  const worker = await startServiceWorker([
    { name: 'garden', url: 'https://nixie.example.test/', isControlled: false },
    { name: 'kitchen', url: 'https://nixie.example.test/threads', isControlled: true },
  ]);

  await worker.tapNotice('https://nixie.example.test/approvals');

  expect(worker.steps).toStrictEqual([
    'close notice',
    'navigate kitchen to https://nixie.example.test/approvals',
    'focus kitchen',
  ]);
});

test('it opens a new window when no window is open', async () => {
  const worker = await startServiceWorker([]);

  await worker.tapNotice('https://nixie.example.test/approvals');

  expect(worker.steps).toStrictEqual(['close notice', 'open https://nixie.example.test/approvals']);
});
