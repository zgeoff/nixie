import type { DescriptionField } from '@heynixie/kernel';

export interface NoteLine {
  readonly label: string;
  readonly value: string;
  readonly path?: readonly (string | number)[];
}

export function buildNoteLines(lines: readonly NoteLine[]): DescriptionField[] {
  return lines.map((line) => ({
    label: line.label,
    value: line.value,
    ...(line.path === undefined ? {} : { edit: { path: line.path, kind: 'text' as const } }),
  }));
}
