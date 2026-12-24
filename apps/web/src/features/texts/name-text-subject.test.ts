import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameTextSubject } from './name-text-subject.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    ...stub,
    readName: () =>
      nameTextSubject({ type: 'texts.text', id: 'text-1' }, (name, input) =>
        runRead(stub.nixie, name, input),
      ),
  };
}

test.each([
  ['+15550100001', 'the text from “+15550100001”'],
  [null, "a text whose record nixie can't read"],
])('it names a text by its sender: %p', async (from, expected) => {
  const ctx = setupTest();

  ctx.updateValue('texts.read', { from, body: 'Seeds are in', atMs: 1_800_000_000_000 });

  await expect(ctx.readName()).resolves.toBe(expected);
});

test('it has no name for a text that is forgotten', async () => {
  const ctx = setupTest();

  ctx.updateResult('texts.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-text' },
  });

  await expect(ctx.readName()).resolves.toBeNull();
});

test("it passes on a read that failed, so the page doesn't call the text forgotten", async () => {
  const ctx = setupTest();

  ctx.updateResult('texts.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  await expect(ctx.readName()).rejects.toThrow();
});
