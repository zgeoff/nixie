import invariant from 'tiny-invariant';

export function parseToolsColumn(text: string): readonly string[] {
  const parsed: unknown = JSON.parse(text);

  invariant(
    Array.isArray(parsed) && parsed.every((tool) => typeof tool === 'string'),
    'tasks_items.tools holds a list of tool names',
  );

  return parsed.filter((tool) => typeof tool === 'string');
}
