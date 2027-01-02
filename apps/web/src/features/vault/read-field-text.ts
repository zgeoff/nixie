// What a named field holds, read once as the form is sent, so the page keeps no copy.
export function readFieldText(fields: HTMLFieldSetElement | null, name: string): string {
  return (
    fields?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value ?? ''
  );
}
