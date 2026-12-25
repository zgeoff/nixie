import type { FieldRole, PageField } from '@heynixie/computer-wire';

// A field of a frame as the page script read it. It holds no value.
export interface RawField {
  // the control's name, or an empty text for one that the page's reading never named
  readonly control: string;
  readonly tag: string;
  readonly type: string | null;
  readonly name: string | null;
  readonly id: string | null;
  readonly autocomplete: string | null;
  readonly label: string | null;

  // the origin the field's form posts to, or null for a field in no form
  readonly postsTo: string | null;

  // the index of the field's form in its document, or -1 for a field in no form
  readonly form: number;
  readonly isVisible: boolean;
  readonly isDisabled: boolean;

  // true when the field or an ancestor in its document has aria-hidden="true"
  readonly isAriaHidden: boolean;
  readonly tabIndex: number;
}

export interface FrameFields {
  readonly origin: string;

  // 0 for the page, and 1 for a frame directly in it
  readonly depth: number;
  readonly fields: readonly RawField[];
}

// Gives each named field of a page the role it may take, or the reason it takes none. The page is
// the first of the frames.
export function pickFieldRoles(frames: readonly FrameFields[]): PageField[] {
  const topOrigin = frames[0]?.origin ?? 'null';
  const cards = pickCardRoles(frames, topOrigin);
  const signIns = pickSignInRoles(frames, topOrigin);

  return frames.flatMap((frame) =>
    frame.fields
      .filter((field) => field.control !== '')
      .map((field) => {
        const judged =
          cards.get(field) ?? signIns.get(field) ?? skip('nothing on it marks a field to fill');

        return {
          control: field.control,
          role: judged.role,
          origin: frame.origin,
          depth: frame.depth,
          postsTo: field.postsTo,
          form: field.form,
          skipped: judged.skipped,
        };
      }),
  );
}

interface Judged {
  readonly role: FieldRole | null;
  readonly skipped: string | null;
}

// The part of a card for each field whose `autocomplete` names one. When two fields that show name
// one part, nobody can tell which of them it belongs in, so neither takes it. A hidden decoy counts
// for nothing.
function pickCardRoles(
  frames: readonly FrameFields[],
  topOrigin: string,
): ReadonlyMap<RawField, Judged> {
  const named = frames.flatMap((frame) =>
    frame.fields.flatMap((field) => {
      const role = pickCardPart(field);

      return role === null ? [] : [{ frame, field, role }];
    }),
  );

  const shown = named.filter((one) => pickHiddenReason(one.field) === null);

  return new Map(
    named.map((one) => {
      const reason =
        pickHiddenReason(one.field) ??
        pickCardRefusal(one.frame, one.field, topOrigin) ??
        (shown.filter((other) => other.role === one.role).length > 1
          ? 'another field names the same part'
          : null);

      return [one.field, reason === null ? { role: one.role, skipped: null } : skip(reason)];
    }),
  );
}

const CARD_PARTS: Readonly<Record<string, FieldRole>> = {
  'cc-number': 'card-number',
  'cc-exp': 'card-expiry',
  'cc-exp-month': 'card-expiry-month',
  'cc-exp-year': 'card-expiry-year',
  'cc-csc': 'card-code',
  'cc-name': 'card-name',
};

function pickCardPart(field: RawField): FieldRole | null {
  if (field.tag !== 'input' && field.tag !== 'select') {
    return null;
  }

  const tokens = (field.autocomplete ?? '').toLowerCase().split(/\s+/u);

  return tokens.map((token) => CARD_PARTS[token]).find((role) => role !== undefined) ?? null;
}

// Why a field is hidden from a person, or null when a person could use it. Payment providers put
// hidden inputs in their card frames whose `autocomplete` names card parts.
function pickHiddenReason(field: RawField): string | null {
  if (!field.isVisible) {
    return 'not visible';
  }

  if (field.isAriaHidden) {
    return 'hidden from assistive technology';
  }

  if (field.tabIndex === -1) {
    return 'out of the tab order';
  }

  return field.isDisabled ? 'disabled' : null;
}

function pickCardRefusal(frame: FrameFields, field: RawField, topOrigin: string): string | null {
  if (!isHTTPS(topOrigin) || !isHTTPS(frame.origin)) {
    return 'not on https';
  }

  if (frame.depth > 1) {
    return 'frame is not the page or a frame it embeds directly';
  }

  const isOwnPost =
    field.postsTo === null || field.postsTo === topOrigin || field.postsTo === frame.origin;

  return isOwnPost ? null : 'form posts to another origin';
}

function isHTTPS(origin: string): boolean {
  return origin.startsWith('https://');
}

function skip(reason: string): Judged {
  return { role: null, skipped: reason };
}

// The first field of a form that can take a role takes it, and each field for a new password takes
// that one, because a form asks for it twice.
function pickSignInRoles(
  frames: readonly FrameFields[],
  topOrigin: string,
): ReadonlyMap<RawField, Judged> {
  const judged = new Map<RawField, Judged>();

  for (const frame of frames) {
    const taken = new Set<string>();

    const passwords = pickPasswordRoles(frame);

    for (const field of frame.fields) {
      const own = judgeSignIn(frame, field, { topOrigin, role: passwords.get(field) ?? null });
      const key = `${String(field.form)} ${own.role ?? ''}`;

      if (own.role === null || own.role === 'new-password') {
        judged.set(field, own);
      } else if (taken.has(key)) {
        judged.set(field, skip('another field took the role'));
      } else {
        taken.add(key);
        judged.set(field, own);
      }
    }
  }

  return judged;
}

// The role of each password input of a frame, form by form. An input with no mark is the password of
// a sign-in when it is the only one, and a new password when there are more. Of 3 or more with none
// marked as the current one, the first unmarked one is it.
function pickPasswordRoles(frame: FrameFields): ReadonlyMap<RawField, FieldRole> {
  const forms = Map.groupBy(frame.fields.filter(isPasswordInput), (field) => field.form);

  return new Map(
    [...forms.values()].flatMap((fields) => {
      const shown = fields.filter((field) => field.isVisible && !field.isDisabled);
      const firstUnmarked = shown.find((field) => pickPasswordMark(field) === null);
      const hasCurrent = shown.some((field) => pickPasswordMark(field) === 'password');
      const isFirstCurrent = !hasCurrent && (shown.length === 1 || shown.length >= 3);

      return fields.map((field) => {
        const unmarkedRole: FieldRole =
          isFirstCurrent && field === firstUnmarked ? 'password' : 'new-password';

        return [field, pickPasswordMark(field) ?? unmarkedRole] as const;
      });
    }),
  );
}

function isPasswordInput(field: RawField): boolean {
  return field.tag === 'input' && (field.type ?? '').toLowerCase() === 'password';
}

const NEW_PASSWORD_MARK = /(?:^|[^a-z])(?:new|confirm|repeat|retype|again)/iu;
const CURRENT_PASSWORD_MARK = /(?:^|[^a-z])(?:current|old|existing)/iu;

function pickPasswordMark(field: RawField): FieldRole | null {
  const autocomplete = (field.autocomplete ?? '').toLowerCase();

  if (autocomplete.includes('new-password')) {
    return 'new-password';
  }

  if (autocomplete.includes('current-password')) {
    return 'password';
  }

  const marks = joinMarks(field);

  if (CURRENT_PASSWORD_MARK.test(marks)) {
    return 'password';
  }

  return NEW_PASSWORD_MARK.test(marks) ? 'new-password' : null;
}

function joinMarks(field: RawField): string {
  return [field.name, field.id, field.label].filter((text) => text !== null).join(' ');
}

interface SignInFacts {
  readonly topOrigin: string;

  // of a password input
  readonly role: FieldRole | null;
}

function judgeSignIn(frame: FrameFields, field: RawField, facts: SignInFacts): Judged {
  const mark = pickSignInMark(field, facts.role);

  if (mark.role === null) {
    return mark;
  }

  if (!field.isVisible) {
    return skip('not visible');
  }

  if (field.isDisabled) {
    return skip('disabled');
  }

  // a username typed into a frame of another site leaks it as a password would
  if (frame.origin !== facts.topOrigin) {
    return skip('frame of another origin');
  }

  return field.postsTo === null || field.postsTo === facts.topOrigin
    ? mark
    : skip('form posts to another origin');
}

const SKIPPED_TYPES: ReadonlySet<string> = new Set([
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
  'date',
]);

const USERNAME_MARK = /e-?mail|user|login|account|identifier|handle/iu;

// The role a field's own marks point to, before any rule about where it sits.
function pickSignInMark(field: RawField, passwordRole: FieldRole | null): Judged {
  if (field.tag !== 'input') {
    return skip(`a ${field.tag}, not a text input`);
  }

  const type = (field.type ?? 'text').toLowerCase();

  if (SKIPPED_TYPES.has(type)) {
    return skip(`type ${type}`);
  }

  const autocomplete = (field.autocomplete ?? '').toLowerCase();

  if (autocomplete.includes('one-time-code')) {
    return { role: 'one-time-code', skipped: null };
  }

  if (passwordRole !== null) {
    return { role: passwordRole, skipped: null };
  }

  const isUsername =
    type === 'email' ||
    /username|email/u.test(autocomplete) ||
    (type !== 'number' && USERNAME_MARK.test(joinMarks(field)));

  return isUsername
    ? { role: 'username', skipped: null }
    : skip('nothing on it marks a sign-in field');
}
