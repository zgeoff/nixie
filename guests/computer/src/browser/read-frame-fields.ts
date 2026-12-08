import type { Frame, Page } from 'playwright-core';
import { z } from 'zod';
import type { FrameFields, RawField } from './pick-field-roles';

// Every frame of the page, the top frame first, with the controls it holds. A frame that closes
// while it is read counts as holding none.
export function readFrameFields(page: Page): Promise<readonly FrameFields[]> {
  const frames = page.frames();

  return Promise.all(
    frames.map((frame, frameIndex) => {
      const parent = frame.parentFrame();
      const parentIndex = parent === null ? null : frames.indexOf(parent);

      return readOneFrame(frame, frameIndex, parentIndex);
    }),
  );
}

// The script that runs inside a frame and lists its controls. It reads each control's marks and
// never its value, so what it returns holds no secret. The browser has no DOM types here, so it is
// a string.
const readFieldsScript = `(() => {
  const originOf = (url) => {
    try { return new URL(url, document.baseURI).origin; } catch { return 'null'; }
  };
  const forms = [...document.forms];
  const isVisible = (el) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
  };
  const text = (value) => value === null || value === undefined ? null : String(value).trim().replace(/\\s+/g, ' ').slice(0, 80);
  const labelOf = (el) => {
    const labelled = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    return text(el.getAttribute('aria-label') || labelled || el.getAttribute('placeholder') || '') || null;
  };
  return JSON.stringify([...document.querySelectorAll('input, select, textarea')].map((el, ordinal) => {
    const form = el.form || null;
    return {
      ordinal,
      tag: el.tagName.toLowerCase(),
      type: el.tagName === 'INPUT' ? text(el.getAttribute('type') || 'text') : null,
      name: text(el.getAttribute('name')),
      id: text(el.getAttribute('id')),
      autocomplete: text(el.getAttribute('autocomplete')),
      label: labelOf(el),
      element: el.getAttribute('data-nixie-e') || '',
      formAction: form ? originOf(form.getAttribute('action') || '') : null,
      formKey: form ? forms.indexOf(form) : -1,
      isVisible: isVisible(el),
      isDisabled: el.disabled === true || el.readOnly === true,
      isAriaHidden: el.closest('[aria-hidden="true"]') !== null,
      tabIndex: el.tabIndex,
    };
  }));
})()`;

const rawFieldSchema = z.object({
  ordinal: z.number(),
  tag: z.string(),
  type: z.string().nullable(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  autocomplete: z.string().nullable(),
  label: z.string().nullable(),
  element: z.string(),
  formAction: z.string().nullable(),
  formKey: z.number(),
  isVisible: z.boolean(),
  isDisabled: z.boolean(),
  isAriaHidden: z.boolean(),
  tabIndex: z.number(),
});

const fieldsSchema = z.array(rawFieldSchema);

async function readOneFrame(
  frame: Frame,
  frameIndex: number,
  parentFrameIndex: number | null,
): Promise<FrameFields> {
  const origin = toOrigin(frame.url());

  try {
    const json: unknown = await frame.evaluate(readFieldsScript);

    const fields: readonly RawField[] = fieldsSchema.parse(JSON.parse(String(json)));

    return { frameIndex, origin, parentFrameIndex, fields };
  } catch {
    return { frameIndex, origin, parentFrameIndex, fields: [] };
  }
}

// The origin of an address, or the text `null` for one that has none, such as a blank frame
export function toOrigin(url: string): string {
  try {
    const origin = new URL(url).origin;

    return origin;
  } catch {
    return 'null';
  }
}

const submitFormSchema = z.object({ formKey: z.number(), formAction: z.string().nullable() });

export type SubmitFacts = z.infer<typeof submitFormSchema>;

// Reads where the submit control's form posts. A formaction on the control itself wins over the
// form's own action, as it does when the page submits. Null when the top frame no longer holds the
// control under its number.
export async function readSubmitFacts(page: Page, selector: string): Promise<SubmitFacts | null> {
  const json: unknown = await page.mainFrame().evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const originOf = (url) => {
    try { return new URL(url, document.baseURI).origin; } catch { return 'null'; }
  };
  const form = el.form || el.closest('form');
  const own = el.getAttribute('formaction');
  const action = own !== null ? own : (form ? form.getAttribute('action') || '' : null);
  return JSON.stringify({
    formKey: form ? [...document.forms].indexOf(form) : -1,
    formAction: action === null ? null : originOf(action),
  });
})()`);

  return typeof json === 'string' ? submitFormSchema.parse(JSON.parse(json)) : null;
}
