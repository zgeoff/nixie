import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameMailSubject } from './name-mail-subject.ts';
import { buildMockListedMail } from './test-utils/build-mock-listed-mail.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    ...stub,
    readName: () =>
      nameMailSubject({ type: 'mail.mail', id: 'mail-1' }, (name, input) =>
        runRead(stub.nixie, name, input),
      ),
  };
}

test.each([
  ['Saturday', 'the mail “Saturday”'],
  ['', 'a mail with no subject'],
  [null, "a mail whose record nixie can't read"],
])('it names a mail by its subject: %p', async (subject, expected) => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail({ subject })], next: null });

  const name = await ctx.readName();

  expect({ name, input: ctx.calls.at(-1)?.input }).toStrictEqual({
    name: expected,
    input: { mailID: 'mail-1' },
  });
});

test('it has no name for a mail that is forgotten', async () => {
  const ctx = setupTest();

  ctx.updateResult('mail.list', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-mail' },
  });

  await expect(ctx.readName()).resolves.toBeNull();
});

test("it passes on a read that failed, so the page doesn't call the mail forgotten", async () => {
  const ctx = setupTest();

  ctx.updateResult('mail.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  await expect(ctx.readName()).rejects.toThrow();
});
