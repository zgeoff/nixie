import type { PageView } from '../types.ts';

export function pickSubmitSite(
  view: Pick<PageView, 'controls' | 'fields'>,
  submit: string,
): string | null {
  const control = view.controls.find((one) => one.control === submit);

  if (control === undefined || control.depth !== 0 || control.form < 0) {
    return null;
  }

  if (control.postsTo !== undefined) {
    return control.postsTo;
  }

  return (
    view.fields.find(
      (field) =>
        field.depth === 0 &&
        field.form === control.form &&
        field.skipped === null &&
        ['username', 'password', 'new-password'].includes(field.role ?? ''),
    )?.postsTo ?? null
  );
}
