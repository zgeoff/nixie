import { expect, test } from 'bun:test';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildWriteCaller } from './build-write-caller';

test('it never marks the conversation as self-note only', () => {
  const context = buildMockToolContext({
    run: { ...buildMockToolContext().run, thread: 'conversation', hasSelfNoteGrant: true },
  });

  expect(buildWriteCaller(context, 'memory.remember')).toMatchObject({ origin: 'conversation' });
  expect(buildWriteCaller(context, 'memory.remember')).not.toHaveProperty('isSelfNoteOnly');
});

test.each([
  { tool: 'memory.remember', isSelfNoteOnly: true },
  { tool: 'memory.edit', isSelfNoteOnly: false },
])(
  'it marks $tool as self-note only for a task run when the grant alone gives it: $isSelfNoteOnly',
  (testCase) => {
    const context = buildMockToolContext({
      run: {
        ...buildMockToolContext().run,
        thread: 'task-1',
        hasSelfNoteGrant: true,
        selfNoteOnlyTools: ['memory.remember'],
      },
    });

    expect(buildWriteCaller(context, testCase.tool)).toMatchObject({
      origin: 'task',
      isSelfNoteOnly: testCase.isSelfNoteOnly,
    });
  },
);
