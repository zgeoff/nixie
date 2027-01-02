import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropStartAction } from './drop-start-action.ts';

test('it drops the action from a start and keeps who started the script, when and why', () => {
  const clear = z
    .record(z.string(), z.json())
    .parse(
      JSON.parse('{"actionID":"action-1","starterID":"thread-1","startedAtMs":1000,"cause":[]}'),
    );

  const payload = { note: 'fern' };

  expect(dropStartAction.up({ clear, payload })).toStrictEqual({
    clear: { starterID: 'thread-1', startedAtMs: 1000, cause: [] },
    payload,
  });
});
