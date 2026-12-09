import type { FillRole } from '@heynixie/wire/computer';
import type { RawField } from '../browser/pick-field-roles';
import { pickFieldRoles } from '../browser/pick-field-roles';

// A control of the top frame as the page script read it, with the fields a test sets
export function buildTestField(overrides: Partial<RawField>): RawField {
  return {
    ordinal: 0,
    tag: 'input',
    type: 'text',
    name: null,
    id: null,
    autocomplete: null,
    label: null,
    element: 'E1',
    formAction: null,
    formKey: 0,
    isVisible: true,
    isDisabled: false,
    isAriaHidden: false,
    tabIndex: 0,
    ...overrides,
  };
}

// The roles that a frame's fields take on a page of https://site.test, with a submit in form 0
export function pickTestRoles(
  fields: RawField[],
  frameOrigin = 'https://site.test',
  roles: readonly FillRole[] = ['username', 'email', 'password'],
): readonly FillRole[] {
  return pickFieldRoles({
    url: 'https://site.test/login',
    topOrigin: 'https://site.test',
    frames: [{ frameIndex: 0, origin: frameOrigin, parentFrameIndex: null, fields }],
    roles,
    submit: { formKey: 0 },
  }).assignments.map((assignment) => assignment.role);
}
