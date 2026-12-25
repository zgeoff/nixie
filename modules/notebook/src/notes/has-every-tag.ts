export function hasEveryTag(noteTags: readonly string[], wanted: readonly string[]): boolean {
  const held = new Set(noteTags.map((tag) => tag.toLowerCase()));

  return wanted.every((tag) => held.has(tag.toLowerCase()));
}
