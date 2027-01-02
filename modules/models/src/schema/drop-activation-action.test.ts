import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropActivationAction } from './drop-activation-action.ts';

test('it drops the action from an activation and keeps the rest of the account', () => {
  const clear = z
    .record(z.string(), z.json())
    .parse(
      JSON.parse(
        '{"ref":"models.key/r1","revision":1,"actionID":"action-1","fingerprint":"abcd1234","lastDay":null,"refusedAtMs":null}',
      ),
    );

  const payload = { note: 'fern' };

  expect(dropActivationAction.up({ clear, payload })).toStrictEqual({
    clear: {
      ref: 'models.key/r1',
      revision: 1,
      fingerprint: 'abcd1234',
      lastDay: null,
      refusedAtMs: null,
    },
    payload,
  });
});
