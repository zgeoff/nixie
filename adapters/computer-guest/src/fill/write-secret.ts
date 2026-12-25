import { ACTION_LIMIT_MS, SECRET_ATTRIBUTE } from '../browser/constants.ts';
import type { GuardedControl } from './read-guarded-control.ts';
import { IDENTITY_SCRIPT } from './read-guarded-control.ts';

type WriteValue = (held: unknown) => unknown;

// It writes through the field's own setter and sends the events that typing sends. A list takes the
// choice whose value or words match, or the one of the same number, such as 04 for 4.
const WRITE_FUNCTION = `({ element: el, identity, value, hides }) => {
  ${IDENTITY_SCRIPT}
  if (!el.isConnected || el.disabled || el.readOnly || identityOf(el) !== identity) return false;
  let wanted = value;
  if (el.tagName === 'SELECT') {
    const options = [...el.options];
    const choice = options.find((option) => option.value === value || option.label.trim() === value) ||
      (/^\\d+$/.test(value) ? options.find((option) => /^\\d+$/.test(option.value) && Number(option.value) === Number(value)) : undefined);
    if (!choice) return false;
    wanted = choice.value;
  }
  const kinds = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement, INPUT: HTMLInputElement };
  const kind = kinds[el.tagName];
  if (!kind) return false;
  if (hides) el.setAttribute('${SECRET_ATTRIBUTE}', '');
  el.focus();
  Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(el, wanted);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: wanted }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}`;

// Checks a control and writes a value into it in one run of a script, so a control that changed gets
// nothing. True once the value is in. The value goes to the script as an argument, never inside its
// text.
export async function writeSecret(
  guarded: GuardedControl,
  value: string,
  isSecret: boolean,
): Promise<boolean> {
  await guarded.element.waitForElementState('editable', { timeout: ACTION_LIMIT_MS });

  const made = await guarded.frame.evaluateHandle<WriteValue>(WRITE_FUNCTION);

  try {
    const written: unknown = await made.evaluate((write, held) => write(held), {
      element: guarded.element,
      identity: guarded.identity,
      value,
      hides: isSecret,
    });

    return written === true;
  } finally {
    await made.dispose();
  }
}
