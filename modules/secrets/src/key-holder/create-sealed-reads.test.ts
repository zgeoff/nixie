import { expect, test } from 'bun:test';
import { startSealingHost } from '../test-utils/start-sealing-host.ts';

async function setupTest() {
  const shed = await startSealingHost();

  const kept = await shed.write((tx) =>
    shed.passwords.put(
      tx,
      { value: 'sow-deep-at-dawn', label: 'door' },
      { keyID: 'key-1', key: new Uint8Array(32).fill(7) },
    ),
  );

  return { ...shed, ref: kept.ref };
}

test('it shows a sealed secret with the key that its holder gives', async () => {
  const ctx = await setupTest();

  ctx.keys.set('key-1', new Uint8Array(32).fill(7));

  const shown = await ctx.host.capability().act('secrets.reveal', { ref: ctx.ref });

  expect(shown).toMatchObject({ kind: 'done', value: { value: 'sow-deep-at-dawn' } });
});

test.each([
  ['no key', []],
  ['a key that sealed something else', [['key-1', new Uint8Array(32).fill(9)] as const]],
])('it refuses a sealed secret with %s, and says how you open it', async (_name, given) => {
  const ctx = await setupTest();

  for (const [keyID, key] of given) {
    ctx.keys.set(keyID, key);
  }

  const shown = await ctx.host.capability().act('secrets.reveal', { ref: ctx.ref });

  expect(shown).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'locked' },
    sentence: 'That secret is locked. Open it with the key under the pot.',
  });
});

test('it refuses a sealed secret plainly when the app has nothing that holds keys', async () => {
  const ctx = await setupTest();
  const plain = await ctx.restartWithoutKeyHolder();
  const shown = await plain.capability().actByName('secrets.reveal', { ref: ctx.ref });

  expect(shown).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'locked' },
    sentence: 'That secret is locked, and nothing in this nixie opens it.',
  });
});
