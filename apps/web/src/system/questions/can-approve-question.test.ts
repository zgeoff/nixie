import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { canApproveQuestion } from './can-approve-question.ts';

test('it reads a drawn description as approvable', () => {
  expect(canApproveQuestion(buildMockQuestion())).toBeTrue();
});

test('it reads a description whose approval changes nothing as not approvable', () => {
  expect(
    canApproveQuestion(
      buildMockQuestion({
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Forget the note “Bean poles”',
            fields: [],
            approvingChangesNothing: true,
          },
          version: 'version-1',
        },
      }),
    ),
  ).toBeFalse();
});
