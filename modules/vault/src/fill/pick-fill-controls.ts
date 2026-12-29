import { match } from 'ts-pattern';
import type { FillControls, FillPurpose, PageView } from '../types.ts';

interface FillAsked {
  readonly purpose: FillPurpose;

  // false for an entry that has none
  readonly hasUsername: boolean;

  // the control that submits the form
  readonly submit: string;
}

export type PickedControls =
  | { readonly kind: 'picked'; readonly controls: FillControls }
  | { readonly kind: 'no-field' };

// The controls that a fill types into, by what goes in each. Each field of a kind takes the same
// text, because a page can ask for a new password twice.
export function pickFillControls(
  asked: FillAsked,
  view: Pick<PageView, 'controls' | 'fields' | 'origin'>,
): PickedControls {
  const submit = view.controls.find((control) => control.control === asked.submit);

  const fields = view.fields.filter((field) => {
    if (submit?.depth === 0) {
      return field.depth > 0 || field.form === submit.form;
    }

    if (field.depth !== submit?.depth || field.form !== submit.form) {
      return false;
    }

    const control = view.controls.find((one) => one.control === field.control);

    return submit.frame === undefined || control?.frame === submit.frame;
  });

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

  return isUsable ? { kind: 'picked', controls } : { kind: 'no-field' };
}
