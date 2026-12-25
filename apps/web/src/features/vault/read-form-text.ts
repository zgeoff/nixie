// What a named field of the form holds, read once as the form is sent, so the page keeps no copy.
export function readFormText(form: HTMLFormElement | null, name: string): string {
  const field = form?.elements.namedItem(name);

  return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? field.value : '';
}
