import { P, match } from 'ts-pattern';
import { formatFileLine } from './format-file-line.ts';
import type { Question, QuestionField } from './types.ts';

type Drawing = Extract<Question['description'], { kind: 'drawn' }>['value'];

export interface DescriptionChange {
  readonly label: string;

  // null for a line that wasn't there
  readonly before: string | null;
  readonly after: string | null;
}

// Each line of a card that reads differently in its new drawing, the sentence first. Lines are paired by
// their label, and the ones that share a label by their order.
export function collectDescriptionChanges(before: Drawing, after: Drawing): DescriptionChange[] {
  // File facts come from a live read. Never quote a name or point the new drawing no longer has.
  const files = new Set(
    after.fields.flatMap((field) =>
      'file' in field && field.facts !== undefined ? [field.file.id] : [],
    ),
  );

  const old = buildLines(before, files);
  const current = buildLines(after, files);

  return [...new Set([...current.keys(), ...old.keys()])]
    .map((key) => ({
      label: (current.get(key) ?? old.get(key))?.label ?? key,
      before: old.get(key)?.text ?? null,
      after: current.get(key)?.text ?? null,
    }))
    .filter((change) => change.before !== change.after);
}

interface Line {
  readonly label: string;
  readonly text: string;
}

function buildLines(drawing: Drawing, files: ReadonlySet<string>): ReadonlyMap<string, Line> {
  const counts = new Map<string, number>();

  const lines = [{ label: 'What it does', value: drawing.sentence }, ...drawing.fields].map(
    (field) => {
      const count = (counts.get(field.label) ?? 0) + 1;

      counts.set(field.label, count);

      return [
        `${field.label} ${String(count)}`,
        { label: field.label, text: formatLine(field, files) },
      ] as const;
    },
  );

  return new Map(lines);
}

function formatLine(field: QuestionField, files: ReadonlySet<string>): string {
  return match(field)
    .with({ html: P.string }, (page) => page.html)
    .with({ file: P.nonNullable }, (file) => {
      const shown = files.has(file.file.id) ? file : { label: file.label, file: file.file };

      return formatFileLine(shown);
    })
    .with({ value: P.string }, (line) => line.value)
    .with({ edit: P.nonNullable }, () => 'a box to fill in')
    .exhaustive();
}
