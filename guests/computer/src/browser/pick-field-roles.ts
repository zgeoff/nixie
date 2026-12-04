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
}

export interface FrameFields {
  readonly frameIndex: number;
  readonly origin: string;
  readonly fields: readonly RawField[];
}

// The submit control of a fill, as the top frame reads it
export interface SubmitForm {
  readonly formKey: number;
}

export interface RoleAssignment {
  readonly frameIndex: number;
  readonly ordinal: number;
  readonly role: FillRole;
}

export interface RolePick {
  readonly report: FillReport;
  readonly assignments: readonly RoleAssignment[];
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

  const assignments: RoleAssignment[] = [];

  const fields = input.frames.flatMap((frame) =>
    frame.fields.map((field) => {
      const outcome = judgeField(input, frame, field);

      if (outcome.role !== null && taken.has(outcome.role)) {
        return toReported(frame, field, null, 'another field took the role');
      }

      if (outcome.role !== null) {
        taken.add(outcome.role);

        assignments.push({
          frameIndex: frame.frameIndex,
          ordinal: field.ordinal,
          role: outcome.role,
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
  };
}

interface Judged {
  readonly role: FillRole | null;
  readonly skipped: string | null;
}

function judgeField(input: RolePickInput, frame: FrameFields, field: RawField): Judged {
  const mark = pickMark(field);

  if (mark.role === null) {
    return mark;
  }

  if (!field.isVisible) {
    return skip('not visible');
  }

  if (field.isDisabled) {
    return skip('disabled');
  }

  if (frame.origin !== input.topOrigin) {
    return skip('frame of another origin');
  }

  if (field.formAction !== null && field.formAction !== input.topOrigin) {
    return skip('form posts to another origin');
  }

  if (input.submit !== null && frame.frameIndex === 0 && field.formKey !== input.submit.formKey) {
    return skip('not in the form of the submit control');
  }

  return input.roles.includes(mark.role) ? mark : skip('no value for the role');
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
function pickMark(field: RawField): Judged {
  if (field.tag !== 'input') {
    return skip(`a ${field.tag}, not a text input`);
  }

  const type = (field.type ?? 'text').toLowerCase();

  if (type === 'password') {
    return { role: 'password', skipped: null };
  }

  if (skippedTypes.has(type)) {
    return skip(`type ${type}`);
  }

  if (type === 'email') {
    return { role: 'email', skipped: null };
  }

  const autocomplete = (field.autocomplete ?? '').toLowerCase();

  if (autocomplete.includes('email')) {
    return { role: 'email', skipped: null };
  }

  if (autocomplete.includes('username')) {
    return { role: 'username', skipped: null };
  }

  const marks = [field.name, field.id, field.label].filter((text) => text !== null).join(' ');

  if (emailMark.test(marks)) {
    return { role: 'email', skipped: null };
  }

  return usernameMark.test(marks)
    ? { role: 'username', skipped: null }
    : skip('nothing on it marks a sign-in field');
}

function skip(reason: string): Judged {
  return { role: null, skipped: reason };
}

function toReported(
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
