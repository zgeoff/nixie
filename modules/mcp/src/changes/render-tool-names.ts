interface ShownNames {
  readonly named: readonly string[];
  readonly more: number | string;
}

// One sentence, or nothing for no names.
export function renderToolNames(label: string, names: ShownNames): readonly string[] {
  if (names.named.length === 0) {
    return [];
  }

  const more = Number(names.more) === 0 ? '' : ` and ${names.more} more`;

  return [`${label}: ${names.named.join(', ')}${more}.`];
}
