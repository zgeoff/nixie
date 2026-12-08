// The fields of the add-a-card form, as the add call takes them
export function readCardFields(element: HTMLFormElement | null) {
  const group = readText(element, 'group');

  return {
    kind: 'card' as const,
    label: readText(element, 'label'),
    secret: {
      number: readText(element, 'number'),
      expiry: readText(element, 'expiry'),
      code: readText(element, 'code'),
    },
    ...(group === '' ? {} : { group }),
  };
}

function readText(element: HTMLFormElement | null, name: string): string {
  const control = element?.elements.namedItem(name);

  return control instanceof HTMLInputElement ||
    control instanceof HTMLSelectElement ||
    control instanceof HTMLTextAreaElement
    ? control.value
    : '';
}
