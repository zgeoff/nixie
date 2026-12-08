import type { FillReport, FillRole } from '@heynixie/wire/computer';

// A control of a frame as the page script read it. It holds no value.
export interface RawField {
  readonly ordinal: number;
  readonly tag: string;
  readonly type: string | null;
  readonly name: string | null;
  readonly id: string | null;
  readonly autocomplete: string | null;
  readonly label: string | null;

  // the snapshot's number for the control, or an empty text for one the snapshot never numbered
  readonly element: string;

  // the origin the field's form posts to, or null for a field in no form
  readonly formAction: string | null;

  // the index of the field's form in its document, or -1 for a field in no form
  readonly formKey: number;
  readonly isVisible: boolean;
  readonly isDisabled: boolean;

  // true when the field or an ancestor in its document has aria-hidden="true"
  readonly isAriaHidden: boolean;
  readonly tabIndex: number;
}

export interface FrameFields {
  readonly frameIndex: number;
  readonly origin: string;

  // the index of the frame's parent, or null for the top frame
  readonly parentFrameIndex: number | null;
  readonly fields: readonly RawField[];
}

// The submit control of a fill, as the top frame reads it
interface SubmitForm {
  readonly formKey: number;
}

export interface RoleAssignment {
  readonly frameIndex: number;
  readonly ordinal: number;
  readonly role: FillRole;

  // what the control looked like when it was read, so the fill can tell that the page replaced it
  readonly tag: string;
  readonly type: string | null;
  readonly name: string | null;
  readonly id: string | null;
}

export interface RolePick {
  readonly report: FillReport;
  readonly assignments: readonly RoleAssignment[];

  // whether a field that the caller has a value for sits where a fill must never go: in a frame of
  // another origin, or in a form that posts to another origin
  readonly isBlocked: boolean;
}

export interface RolePickInput {
  readonly url: string;
  readonly topOrigin: string;
  readonly frames: readonly FrameFields[];

  // the roles the caller has a value for, or all of them when it only looks
  readonly roles: readonly FillRole[];

  // null for a look, which asks for no form
  readonly submit: SubmitForm | null;
}

// Gives each field of each frame the role it may take, and the reason it takes none. Every role
// follows the password's rule, because a username typed into a frame of another site leaks it too.
export function pickFieldRoles(input: RolePickInput): RolePick {
  const taken = new Set<FillRole>();

  const passwordRoles = pickPasswordRoles(input);
  const assignments: RoleAssignment[] = [];
  let isBlocked = false;

  const fields = input.frames.flatMap((frame) =>
    frame.fields.map((field) => {
      const outcome = judgeField(input, frame, field, passwordRoles);

      isBlocked ||= outcome.isBlocked;

      if (outcome.role !== null && outcome.role !== 'new_password' && taken.has(outcome.role)) {
        return toReported(frame, field, null, 'another field took the role');
      }

      if (outcome.role !== null) {
        taken.add(outcome.role);

        assignments.push({
          frameIndex: frame.frameIndex,
          ordinal: field.ordinal,
          role: outcome.role,
          tag: field.tag,
          type: field.type,
          name: field.name,
          id: field.id,
        });
      }

      return toReported(frame, field, outcome.role, outcome.skipped);
    }),
  );

  return {
    report: {
      url: input.url,
      frames: input.frames.map((frame) => ({
        origin: frame.origin,
        isAllowed: frame.origin === input.topOrigin,
      })),
      fields,
      error: null,
    },
    assignments,
    isBlocked,
  };
}

// The role of each password input. An input with no mark takes the new role, except the first
// unmarked one when the caller has both roles, no input of the submitted form is marked current and
// that form holds 3 password inputs or more.
function pickPasswordRoles(input: RolePickInput): ReadonlyMap<RawField, FillRole> {
  const roles = new Map<RawField, FillRole>();

  const hasNew = input.roles.includes('new_password');
  const hasCurrent = input.roles.includes('current_password');

  if (!hasNew && !hasCurrent) {
    return roles;
  }

  const isLook = input.roles.includes('password');

  const passwords = input.frames.flatMap((frame) =>
    frame.fields.filter(
      (field) =>
        field.tag === 'input' &&
        (field.type ?? '').toLowerCase() === 'password' &&
        frame.origin === input.topOrigin &&
        isInSubmittedForm(input, frame, field) &&
        field.isVisible &&
        !field.isDisabled,
    ),
  );

  const unmarked = passwords.filter((field) => pickPasswordMark(field) === null);

  const isCurrentMissing =
    hasCurrent &&
    hasNew &&
    unmarked.length > 0 &&
    passwords.length >= 3 &&
    !passwords.some((field) => pickPasswordMark(field) === 'current_password');

  const unmarkedRole = hasNew ? 'new_password' : 'current_password';

  for (const field of input.frames.flatMap((frame) => frame.fields)) {
    const mark = pickPasswordMark(field);

    if (mark !== null) {
      roles.set(field, mark);
    } else if (isLook) {
      roles.set(field, 'password');
    } else if (isCurrentMissing && field === unmarked[0]) {
      roles.set(field, 'current_password');
    } else {
      roles.set(field, unmarkedRole);
    }
  }

  return roles;
}

// A field of a frame below the top one counts as the form's own, because the submit control's form
// lives in the top frame. A look asks for no form, so every field counts.
function isInSubmittedForm(input: RolePickInput, frame: FrameFields, field: RawField): boolean {
  return input.submit === null || frame.frameIndex !== 0 || field.formKey === input.submit.formKey;
}

const newPasswordMark = /(?:^|[^a-z])(?:new|confirm|repeat|retype|again)/iu;
const currentPasswordMark = /(?:^|[^a-z])(?:current|old|existing)/iu;

function pickPasswordMark(field: RawField): FillRole | null {
  const autocomplete = (field.autocomplete ?? '').toLowerCase();

  if (autocomplete.includes('new-password')) {
    return 'new_password';
  }

  if (autocomplete.includes('current-password')) {
    return 'current_password';
  }

  const marks = [field.name, field.id, field.label].filter((text) => text !== null).join(' ');

  if (currentPasswordMark.test(marks)) {
    return 'current_password';
  }

  return newPasswordMark.test(marks) ? 'new_password' : null;
}

interface Judged {
  readonly role: FillRole | null;
  readonly skipped: string | null;
  readonly isBlocked: boolean;
}

function judgeField(
  input: RolePickInput,
  frame: FrameFields,
  field: RawField,
  passwordRoles: ReadonlyMap<RawField, FillRole>,
): Judged {
  const mark = pickMark(field, passwordRoles);

  if (mark.role === null) {
    return mark;
  }

  if (!field.isVisible) {
    return skip('not visible');
  }

  if (field.isDisabled) {
    return skip('disabled');
  }

  const isRequested = input.roles.includes(mark.role);

  if (frame.origin !== input.topOrigin) {
    return skip('frame of another origin', isRequested);
  }

  if (field.formAction !== null && field.formAction !== input.topOrigin) {
    return skip('form posts to another origin', isRequested);
  }

  if (!isInSubmittedForm(input, frame, field)) {
    return skip('not in the form of the submit control');
  }

  return isRequested ? mark : skip('no value for the role');
}

const skippedTypes: ReadonlySet<string> = new Set([
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
  'number',
  'date',
]);

const emailMark = /e-?mail/iu;
const usernameMark = /user|login|account|identifier|handle/iu;

// The role a control's own marks point to, before any rule about where it sits
function pickMark(field: RawField, passwordRoles: ReadonlyMap<RawField, FillRole>): Judged {
  if (field.tag !== 'input') {
    return skip(`a ${field.tag}, not a text input`);
  }

  const type = (field.type ?? 'text').toLowerCase();

  if (type === 'password') {
    return { role: passwordRoles.get(field) ?? 'password', skipped: null, isBlocked: false };
  }

  if (skippedTypes.has(type)) {
    return skip(`type ${type}`);
  }

  if (type === 'email') {
    return { role: 'email', skipped: null, isBlocked: false };
  }

  const autocomplete = (field.autocomplete ?? '').toLowerCase();

  if (autocomplete.includes('email')) {
    return { role: 'email', skipped: null, isBlocked: false };
  }

  if (autocomplete.includes('username')) {
    return { role: 'username', skipped: null, isBlocked: false };
  }

  const marks = [field.name, field.id, field.label].filter((text) => text !== null).join(' ');

  if (emailMark.test(marks)) {
    return { role: 'email', skipped: null, isBlocked: false };
  }

  return usernameMark.test(marks)
    ? { role: 'username', skipped: null, isBlocked: false }
    : skip('nothing on it marks a sign-in field');
}

function skip(reason: string, isBlocked = false): Judged {
  return { role: null, skipped: reason, isBlocked };
}

export function toReported(
  frame: FrameFields,
  field: RawField,
  role: FillRole | null,
  skipped: string | null,
): FillReport['fields'][number] {
  return {
    element:
      field.element === ''
        ? `f${String(frame.frameIndex)}.${String(field.ordinal)}`
        : field.element,
    tag: field.tag,
    type: field.type,
    name: field.name,
    id: field.id,
    autocomplete: field.autocomplete,
    label: field.label,
    frameOrigin: frame.origin,
    formAction: field.formAction,
    isVisible: field.isVisible,
    role,
    skipped,
  };
}
