import { expect, test } from 'bun:test';
import { renderMemorySources } from './render-memory-sources';

function setupTest() {
  return {
    buildSource: (overrides: Partial<Parameters<typeof renderMemorySources>[0][number]> = {}) => ({
      eventID: 4182,
      isForgotten: false,
      kind: 'owner_message' as const,
      task: null,
      tool: null,
      ...overrides,
    }),
  };
}

test('it names the first 3 cited events and counts the rest', () => {
  const ctx = setupTest();
  const sources = [1, 2, 3, 4, 5].map((eventID) => ctx.buildSource({ eventID }));

  expect(renderMemorySources(sources, 'Robin')).toBe(
    "cites Robin's message #1, Robin's message #2, Robin's message #3 and 2 more",
  );
});

test('it names all 3 cited events of a version that cites 3', () => {
  const ctx = setupTest();
  const sources = [1, 2, 3].map((eventID) => ctx.buildSource({ eventID }));

  expect(renderMemorySources(sources, 'Robin')).toBe(
    "cites Robin's message #1, Robin's message #2, Robin's message #3",
  );
});

test('it renders no line for a version that cites nothing', () => {
  expect(renderMemorySources([], 'Robin')).toBeNull();
});

test('it names a cited message of the person by their name', () => {
  const ctx = setupTest();

  expect(renderMemorySources([ctx.buildSource()], 'Robin')).toBe("cites Robin's message #4182");
});

test('it names the tool of a cited tool result', () => {
  const ctx = setupTest();

  expect(
    renderMemorySources(
      [ctx.buildSource({ eventID: 4190, kind: 'tool_result', tool: 'mail.read' })],
      'Robin',
    ),
  ).toBe('cites a mail.read result #4190');
});

test('it shows a forgotten event by its ID alone, beside the events that remain', () => {
  const ctx = setupTest();

  expect(
    renderMemorySources(
      [ctx.buildSource({ isForgotten: true }), ctx.buildSource({ eventID: 9 })],
      'Robin',
    ),
  ).toBe("cites #4182, since forgotten, Robin's message #9");
});
