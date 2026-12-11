import { expect, test } from 'bun:test';
import { formatMemorySource } from './format-memory-source';

function setupTest() {
  return {
    buildSource: (overrides: Partial<Parameters<typeof formatMemorySource>[0]> = {}) => ({
      eventID: 4182,
      isCut: false,
      isForgotten: false,
      kind: 'owner_message' as const,
      task: null,
      text: 'I moved to Lisbon',
      tool: null,
      ...overrides,
    }),
  };
}

test('it names a cited message of yours by its ID', () => {
  const ctx = setupTest();

  expect(formatMemorySource(ctx.buildSource())).toBe('Cites your message #4182');
});

test('it names the tool of a cited tool result', () => {
  const ctx = setupTest();
  const source = ctx.buildSource({ eventID: 4190, kind: 'tool_result', tool: 'mail.read' });

  expect(formatMemorySource(source)).toBe('Cites a mail.read result #4190');
});

test('it names the task of a cited task message', () => {
  const ctx = setupTest();
  const source = ctx.buildSource({ kind: 'task_message', task: 'k3v8' });

  expect(formatMemorySource(source)).toBe('Cites a task message #4182 in task k3v8');
});

test('it shows a forgotten event by its ID alone', () => {
  const ctx = setupTest();
  const source = ctx.buildSource({ isForgotten: true, text: null });

  expect(formatMemorySource(source)).toBe('Cites #4182, since forgotten');
});
