import { expect, test } from 'bun:test';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { formatForgetStop } from './format-forget-stop.ts';

test('it counts the items that went and those left', () => {
  const words = formatForgetStop({ forgotten: 1, left: 3 }, [new Error('the kettle broke')]);

  expect(words).toBe('The forget did not finish. 1 item forgotten, 3 left.');
});

test('it leaves the counts open when nixie never answered, because that item may be gone', () => {
  const words = formatForgetStop({ forgotten: 1, left: 3 }, [new NoAnswerError('memory.forget')]);

  expect(words).toBe('The forget did not finish. At least 1 item forgotten, at most 3 left.');
});
