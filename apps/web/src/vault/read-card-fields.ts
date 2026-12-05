// The fields of the add-a-card form, as the add call takes them
export function readCardFields(element: HTMLFormElement | null) {
  const group = readText(element, 'group');
  const currency = readText(element, 'currency').toUpperCase();
  const monthlyBudget = readText(element, 'monthlyBudget');

  const frameOrigins = readText(element, 'frameOrigins')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => new URL(line).origin);

  return {
    kind: 'card' as const,
    label: readText(element, 'label'),
    currency: currency === '' ? null : currency,
    secret: {
      number: readText(element, 'number'),
      expiry: readText(element, 'expiry'),
      code: readText(element, 'code'),
    },
    frameOrigins,
    ...(group === '' ? {} : { group }),
    ...(monthlyBudget === '' ? {} : { monthlyBudget }),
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
