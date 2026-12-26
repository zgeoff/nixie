// The v2 log refuses past 100 levels, and the sealed payload wraps each column a level deeper, so
// 90 leaves room.
const maxJsonDepth = 90;

// Walks the value without recursion, so a deeply nested value cannot exhaust the stack. The v2 log
// takes only finite numbers, and JSON.parse reads one too large to hold, such as 1e400, as Infinity.
export function pickJsonValueIssue(value: unknown): string | null {
  const pending: [unknown, number][] = [[value, 1]];

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [item, depth] = next;

    if (typeof item === 'number' && !Number.isFinite(item)) {
      return 'holds a number too large for JSON';
    }

    if (typeof item === 'object' && item !== null) {
      if (depth > maxJsonDepth) {
        return `nests deeper than ${String(maxJsonDepth)} levels`;
      }

      for (const child of Object.values(item)) {
        pending.push([child, depth + 1]);
      }
    }
  }

  return null;
}
