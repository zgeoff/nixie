import { expect, test } from 'bun:test';
import { buildMockQuestion } from './build-mock-question.ts';

test('it builds an open question with a drawn description', () => {
  expect(buildMockQuestion()).toMatchObject({
    id: 'question-1',
    state: { kind: 'open' },
    description: { kind: 'drawn', version: 'version-1' },
  });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockQuestion({ id: 'question-2', description: { kind: 'failed' } })).toMatchObject({
    id: 'question-2',
    description: { kind: 'failed' },
  });
});
