import { expect, test } from 'bun:test';
import { renderAPIFailure } from './render-api-failure.ts';

test('it names the status and the kind of a refused request, and none of its words', () => {
  const text = renderAPIFailure({ status: 403, code: 'fern', message: 'key abc-123' }, 'auth');

  expect(text).toBe('the model API answered 403 (auth)');
});

test('it names the kind of a failure that came inside an answer', () => {
  const text = renderAPIFailure({ status: null, code: null, message: 'busy' }, 'overloaded');

  expect(text).toBe('the model API ended its answer with a failure (overloaded)');
});
