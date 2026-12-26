import { expect, test } from 'bun:test';
import { createTestOpener } from '../test-utils/create-test-opener.ts';
import { createV1Kept } from '../test-utils/create-v1-kept.ts';
import { createV1Sealed } from '../test-utils/create-v1-sealed.ts';
import { readDeploymentKey } from './create-sealed-opener.ts';

async function setupTest(keyText: string) {
  const opener = await createTestOpener(keyText);

  return { opener };
}

test('it opens content sealed the way v1 seals it', async () => {
  const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const ctx = await setupTest(keyText);

  const sealed = await createV1Sealed({
    deploymentKeyText: keyText,
    keyID: 'k-1',
    parts: ['SYNTH-alpha'],
  });

  const opened = await ctx.opener.open('k-1', sealed.wrapped, sealed.content, 'k-1');

  expect(opened).toStrictEqual({ kind: 'open', bytes: new TextEncoder().encode('SYNTH-alpha') });
});

test('it opens an attachment bound to its position', async () => {
  const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const ctx = await setupTest(keyText);

  const sealed = await createV1Sealed({
    deploymentKeyText: keyText,
    keyID: 'k-1',
    parts: ['{}', 'SYNTH-attachment'],
  });

  const [attachment = new Uint8Array()] = sealed.attachments;

  const opened = await ctx.opener.open('k-1', sealed.wrapped, attachment, 'k-1#0');

  expect(opened).toStrictEqual({
    kind: 'open',
    bytes: new TextEncoder().encode('SYNTH-attachment'),
  });
});

test("it opens a value of a feature's own table with what v1 bound it to, and with nothing else", async () => {
  const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const ctx = await setupTest(keyText);

  const sealed = await createV1Sealed({
    deploymentKeyText: keyText,
    keyID: 'k-1',
    parts: [{ text: 'SYNTH-alpha', additionalData: 'k-1:sheds:door' }],
  });

  const opened = await ctx.opener.open('k-1', sealed.wrapped, sealed.content, 'k-1:sheds:door');
  const other = await ctx.opener.open('k-1', sealed.wrapped, sealed.content, 'k-1:sheds:roof');

  expect({ opened, other }).toStrictEqual({
    opened: { kind: 'open', bytes: new TextEncoder().encode('SYNTH-alpha') },
    other: { kind: 'unreadable' },
  });
});

test('it reads content under the wrong deployment key as unreadable', async () => {
  const ctx = await setupTest(Buffer.from(new Uint8Array(32).fill(9)).toString('base64'));

  const sealed = await createV1Sealed({
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    keyID: 'k-1',
    parts: ['SYNTH-alpha'],
  });

  const opened = await ctx.opener.open('k-1', sealed.wrapped, sealed.content, 'k-1');

  expect(opened).toStrictEqual({ kind: 'unreadable' });
});

test('it reads content moved to another key ID as unreadable', async () => {
  const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const ctx = await setupTest(keyText);

  const sealed = await createV1Sealed({
    deploymentKeyText: keyText,
    keyID: 'k-1',
    parts: ['SYNTH-alpha'],
  });

  const opened = await ctx.opener.open('k-1', sealed.wrapped, sealed.content, 'k-2');

  expect(opened).toStrictEqual({ kind: 'unreadable' });
});

test.each(['', 'low-tide-at-dawn', '\uFEFFtide für süß'])(
  "it opens %p, which v1's vault kept as a key",
  async (value) => {
    const keyText = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

    const ctx = await setupTest(keyText);

    const kept = { deploymentKeyText: keyText, keyID: 'k-1', column: 'secret', value };

    const wrapped = await createV1Kept(kept);
    const opened = await ctx.opener.openKept('k-1', wrapped, 'secret');

    expect(opened).toStrictEqual({ kind: 'open', bytes: new TextEncoder().encode(value) });
  },
);

test.each([
  ['another key ID', 7, 'k-2', 'secret'],
  ['another column', 7, 'k-1', 'label'],
  ['another deployment key', 9, 'k-1', 'secret'],
])("it reads a value of v1's vault under %s as unreadable", async (_case, fill, keyID, column) => {
  const ctx = await setupTest(Buffer.from(new Uint8Array(32).fill(fill)).toString('base64'));

  const wrapped = await createV1Kept({
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    keyID: 'k-1',
    column: 'secret',
    value: 'low-tide-at-dawn',
  });

  const opened = await ctx.opener.openKept(keyID, wrapped, column);

  expect(opened).toStrictEqual({ kind: 'unreadable' });
});

test('#readDeploymentKey refuses a key that is not 32 bytes', async () => {
  const key = await readDeploymentKey(Buffer.from('short').toString('base64'));

  expect(key).toBeNull();
});
