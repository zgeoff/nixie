// Which tools came and went, or null when none did.
export function renderToolChange(before: readonly string[], now: readonly string[]): string | null {
  const added = now.filter((name) => !before.includes(name)).toSorted();
  const removed = before.filter((name) => !now.includes(name)).toSorted();

  const parts = [
    ...(added.length === 0 ? [] : [`New tools: ${added.join(', ')}.`]),
    ...(removed.length === 0 ? [] : [`Tools you no longer have: ${removed.join(', ')}.`]),
  ];

  return parts.length === 0 ? null : parts.join(' ');
}
