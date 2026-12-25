import type { QuestionField } from './types.ts';

type FileField = Extract<QuestionField, { readonly file: unknown }>;

// A stored file by its name and type, and the point on it the action names, until the page can show
// the file itself.
export function formatFileLine(field: FileField): string {
  const file =
    field.facts === undefined ? 'A stored file' : `${field.facts.name} (${field.facts.type})`;

  return field.point === undefined
    ? file
    : `${file}, at the point ${String(field.point.x)}, ${String(field.point.y)}`;
}
