import { expect, test } from 'bun:test';
import type { WireActionResult } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readSentFiles } from './read-sent-files.ts';

function setupTest() {
  const stub = buildStubNixie({ 'code.read-sent': { sent: [] } });
  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  return { ...stub, read };
}

test('it names the files that a code run sent to you', async () => {
  const ctx = setupTest();

  ctx.updateValue('code.read-sent', { sent: ['costs'] });

  const sent = await readSentFiles(['plan', 'costs'], ctx.read);

  expect(sent).toStrictEqual(['costs']);
});

test.each<[string, WireActionResult]>([
  ['in an app that has no code feature', { kind: 'unreachable', operation: 'code.read-sent' }],
  [
    'when a rule denies the read',
    { kind: 'denied', actionID: 'action-1', reason: { text: 'quiet hours', credits: [] } },
  ],
])('it names no file %s', async (_case, result) => {
  const ctx = setupTest();

  ctx.updateResult('code.read-sent', result);

  const sent = await readSentFiles(['plan'], ctx.read);

  expect(sent).toStrictEqual([]);
});

test('it throws when the read fails', async () => {
  const ctx = setupTest();

  ctx.updateResult('code.read-sent', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await expect(readSentFiles(['plan'], ctx.read)).rejects.toThrow();
});
