import { match } from 'ts-pattern';
import type { FillControls, FillPurpose, PageField, PageView } from '../types.ts';

interface FillAsked {
  readonly purpose: FillPurpose;

  // false for an entry that has none
  readonly hasUsername: boolean;

  // the control that submits the form
  readonly submit: string;
}

export type PickedControls =
  | { readonly kind: 'picked'; readonly controls: FillControls }
  | { readonly kind: 'no-field' }

  // the form sends to another site than the page's own
  | { readonly kind: 'posts-elsewhere' };

// The controls that a fill types into, by what goes in each. Each field of a kind takes the same
// text, because a page can ask for a new password twice.
export function pickFillControls(
  asked: FillAsked,
  view: Pick<PageView, 'controls' | 'fields' | 'origin'>,
): PickedControls {
  const submit = view.controls.find((control) => control.control === asked.submit);
  const form = submit?.depth === 0 ? submit.form : null;

  // A field of a frame counts as one of the form, which can hold the frame. A control in a frame
  // submits no form of the page around it.
  const fields = view.fields.filter((field) => field.depth > 0 || field.form === form);

  const list = (role: string) =>
    fields
      .filter((field) => field.role === role && field.skipped === null)
      .map((field) => field.control);

  const username = list('username');
  const password = list('password');
  const newPassword = list('new-password');

  const controls = match(asked.purpose)
    .with('sign-in', () => ({
      username: asked.hasUsername ? username : [],
      password,
      newPassword: [],
    }))

    // A form with one password field that nothing marks shows it as the current one.
    .with('sign-up', () => ({
      username,
      password: [],
      newPassword: newPassword.length > 0 ? newPassword : password,
    }))

    // A page that a reset mail opens can have one unmarked field, and a sign-in has a username beside
    // it.
    .with('change-password', () =>
      newPassword.length > 0 || username.length > 0
        ? { username: [], password, newPassword }
        : { username: [], password: [], newPassword: password },
    )
    .exhaustive();

  const isUsable =
    asked.purpose === 'sign-in'
      ? controls.username.length + controls.password.length > 0
      : controls.newPassword.length > 0;

  if (isUsable) {
    return { kind: 'picked', controls };
  }

  return fields.some((field) => isPostedElsewhere(field, view.origin))
    ? { kind: 'posts-elsewhere' }
    : { kind: 'no-field' };
}

function isPostedElsewhere(field: PageField, origin: string): boolean {
  return field.role === null && field.postsTo !== null && field.postsTo !== origin;
}
