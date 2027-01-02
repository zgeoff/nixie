import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

function setupTest() {
  return startTestDistribution(() => {
    const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

    return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
  });
}

test('it says what to paste when a provider that takes a key gets none', async () => {
  const ctx = await setupTest();
  const refused = await ctx.owner.attempt('models.connect', { provider: 'orchard', label: 'Leaf' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'needs-key', asks: 'Paste a key from the test.' },
  });
});

test.each([
  { problem: 'a short key', provider: 'orchard', key: 'short', kind: 'invalid' },
  { problem: 'a numeric key', provider: 'orchard', key: '0123456789', kind: 'invalid' },
  {
    problem: 'a key with two lines',
    provider: 'orchard',
    key: 'one-key\ntwo-key',
    kind: 'invalid',
  },
  { problem: 'an unknown provider', provider: 'easel', key: 'easel-key-1', kind: 'refused' },
])('it refuses $problem', async (row) => {
  const ctx = await setupTest();

  const refused = await ctx.owner.attempt('models.connect', {
    provider: row.provider,
    key: row.key,
    label: 'Plantings',
  });

  expect(refused.kind).toBe(row.kind);
});

test('it trims a pasted key on both connection and replacement before keeping it', async () => {
  const ctx = await setupTest();

  const key = 'pollen-lake-elm';
  const padded = ` \t${key}\r\n`;
  const provider = 'orchard';

  await ctx.owner.act('models.connect', { provider, label: 'Grove', key });
  await ctx.owner.act('models.connect', { provider, label: 'Garden', key: padded });

  const before = await ctx.owner.act('models.read', {});

  const [original, pasted] = before.connections;

  invariant(original !== undefined && pasted !== undefined);

  expect(original.fingerprint).toStrictEqual(expect.any(String));
  expect(pasted.fingerprint).toBe(original.fingerprint);

  await ctx.owner.act('models.replace', {
    connectionID: original.connectionID,
    sameAccount: true,
    expectedRevision: 1,
    key: padded,
  });

  const after = await ctx.owner.act('models.read', {});

  expect(after.connections[0]).toMatchObject({ revision: 2, fingerprint: original.fingerprint });
});
