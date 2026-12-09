import type { MarkedForm } from './build-guarded-forms';

// Whether the text holds any of the forms, with the text read as it is
export function hasMarkedForm(text: string, marked: readonly MarkedForm[]): boolean {
  return marked.some((entry) =>
    typeof entry.form === 'string'
      ? entry.form !== '' && text.includes(entry.form)
      : new RegExp(entry.form.source, entry.form.flags.replace('g', '')).test(text),
  );
}
