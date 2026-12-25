import { V1_TOOL_ALLOWS_TOO } from '../v1-tools/v1-tool-holds-too.ts';

// The installed operations an allow has to name besides the ones its tools matched, each once.
export function collectAllowedToo(
  matched: readonly string[],
  installed: ReadonlyMap<string, unknown>,
): readonly string[] {
  const named = matched.flatMap((operation) => V1_TOOL_ALLOWS_TOO.get(operation) ?? []);

  return [...new Set(named)].filter(
    (operation) => installed.has(operation) && !matched.includes(operation),
  );
}
