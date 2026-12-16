export type PickedTools =
  | { readonly kind: 'tools'; readonly tools: readonly string[] }
  | {
      readonly kind: 'unknown-tools';
      readonly unknown: readonly string[];
      readonly available: readonly string[];
    };

// A task gets only tools a task may hold: the ones the start names, once each, or all of them.
export function pickTaskTools(
  requested: readonly string[] | undefined,
  available: readonly string[],
): PickedTools {
  if (requested === undefined) {
    return { kind: 'tools', tools: available };
  }

  const unknown = requested.filter((name) => !available.includes(name));

  if (unknown.length > 0) {
    return { kind: 'unknown-tools', unknown, available };
  }

  return { kind: 'tools', tools: available.filter((name) => requested.includes(name)) };
}
