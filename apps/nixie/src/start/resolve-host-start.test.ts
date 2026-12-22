import { expect, test } from 'bun:test';
import { resolveHostStart } from './resolve-host-start.ts';
import type { HostRefusal } from './types.ts';

function setupTest() {
  const stops = { network: 0 };

  return {
    stops,
    parts: {
      search: { close: () => Promise.reject(new Error('the keyword index would not close')) },
      stopNetwork: () => {
        stops.network += 1;
      },
    },
  };
}

test('it keeps a refused start and joins the error of a search close that throws into its detail', async () => {
  const ctx = setupTest();

  const refusal = await resolveHostStart(
    Promise.resolve<HostRefusal>({
      kind: 'refused',
      reason: 'projection',
      detail: 'a projection failed to rebuild',
    }),
    ctx.parts,
  );

  expect({ refusal, stops: ctx.stops.network }).toStrictEqual({
    refusal: {
      kind: 'refused',
      reason: 'projection',
      detail:
        'a projection failed to rebuild; search failed to close: the keyword index would not close',
    },
    stops: 1,
  });
});

test("it rethrows a failed start's own error when the search close throws too", async () => {
  const ctx = setupTest();
  const start = Promise.reject(new Error('the projection rebuild threw'));

  await expect(resolveHostStart(start, ctx.parts)).rejects.toThrowWithMessage(
    Error,
    'the projection rebuild threw',
  );
});
