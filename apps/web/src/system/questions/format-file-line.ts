import { formatFileSize } from '../files/format-file-size.ts';
import type { QuestionField } from './types.ts';

type FileField = Extract<QuestionField, { readonly file: unknown }>;

// A stored file by its name and its size, such as plan.pdf (1.2 MiB), and the point on it the action
// names. Without the size, the line gives the file's type.
export function formatFileLine(field: FileField, bytes?: number): string {
  const file =
    field.facts === undefined
      ? 'A stored file'
      : `${field.facts.name} (${bytes === undefined ? field.facts.type : formatFileSize(bytes)})`;

  return field.point === undefined
    ? file
    : `${file}, at the point ${String(field.point.x)}, ${String(field.point.y)}`;
}
