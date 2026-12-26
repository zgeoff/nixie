import type { StoredEvent } from './format-event-shape.ts';

const ACTION_INPUT = 'input.';

// The paths in an event whose keys are data. An event takes the paths of the feature that wrote it.
// The kernel's record that starts a call takes the input paths of the feature whose operation it is.
export function pickDataKeys(
  event: Pick<StoredEvent, 'kind' | 'clear'>,
  dataKeys: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const operation = event.clear['operation'];

  if (event.kind === 'kernel.action-started' && typeof operation === 'string') {
    return getPaths(operation, dataKeys)
      .filter((path) => path.startsWith(ACTION_INPUT))
      .map((path) => `payload.${path}`);
  }

  return getPaths(event.kind, dataKeys);
}

function getPaths(
  name: string,
  dataKeys: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const [feature = ''] = name.split('.', 1);

  return dataKeys.get(feature) ?? [];
}
