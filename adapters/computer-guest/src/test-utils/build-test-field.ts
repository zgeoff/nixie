import type { RawField } from '../page/pick-field-roles.ts';

// A text input of a page's first form, as the page script reads it, with the marks a test sets.
export function buildTestField(overrides: Partial<RawField>): RawField {
  return {
    control: 'E1',
    tag: 'input',
    type: 'text',
    name: null,
    id: null,
    autocomplete: null,
    label: null,
    postsTo: null,
    form: 0,
    isVisible: true,
    isDisabled: false,
    isAriaHidden: false,
    tabIndex: 0,
    ...overrides,
  };
}
