// The sentence of an operation's description that stands beside its function in the list: the first.
export function pickGuidance(description: string): string {
  const flat = description.replaceAll(/\s+/gu, ' ').trim();

  return /^.*?[.!?](?= |$)/u.exec(flat)?.[0] ?? flat;
}
