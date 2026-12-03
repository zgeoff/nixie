import { findRenamedToolName } from './renamed-tool-names';

// Moves each cap that a task keyed by an old tool name to the tool's current name. A cap already
// keyed by the current name wins over one under the old name.
export function toRenamedCallCaps(
  caps: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const renamed: Record<string, number> = {};

  for (const [tool, cap] of Object.entries(caps)) {
    const current = findRenamedToolName(tool);

    if (current === null) {
      renamed[tool] = cap;
    } else if (!Object.hasOwn(caps, current)) {
      renamed[current] = cap;
    }
  }

  return renamed;
}
