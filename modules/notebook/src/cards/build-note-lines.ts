import type { DescriptionField } from '@heynixie/kernel';

export interface NoteLine {
  readonly label: string;
  readonly value: string;
  readonly path?: readonly (string | number)[];
}

// The lines of a card, each one folded when the note is private.
export function buildNoteLines(lines: readonly NoteLine[], isPrivate: boolean): DescriptionField[] {
  return lines.map((line) => ({
    label: line.label,
    value: line.value,
    ...(line.path === undefined ? {} : { edit: { path: line.path, kind: 'text' as const } }),
    ...(isPrivate ? { isPrivate: true as const } : {}),
  }));
}
