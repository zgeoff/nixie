import type { Frame } from 'playwright-core';
import { z } from 'zod';
import { CONTROL_ATTRIBUTE } from '../browser/constants.ts';
import { IS_CARD_FIELD_SCRIPT } from '../browser/is-card-field-script.ts';
import { readWithin } from '../screen/read-within.ts';
import { FIND_ALL_SCRIPT } from './find-all-script.ts';
import type { FrameFields } from './pick-field-roles.ts';
import { toOrigin } from './to-origin.ts';

// Every frame in turn, with the fields it holds. A frame that closes while it is read, or is too
// busy to answer, holds none.
export function readFrameFields(frames: readonly Frame[]): Promise<readonly FrameFields[]> {
  return Promise.all(frames.map((frame) => readOneFrame(frame)));
}

// The script that runs inside a frame and lists its fields. It reads each one's marks and never its
// value, so what it returns holds no secret. The browser has no DOM types here, so it is a string.
const FIELDS_SCRIPT = `(() => {
  const isCardField = ${IS_CARD_FIELD_SCRIPT};
  const originOf = (url) => {
    try { return new URL(url, document.baseURI).origin; } catch { return 'null'; }
  };
  const findAll = ${FIND_ALL_SCRIPT};
  const forms = findAll('form');
  const isVisible = (el) => {
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0;
  };
  const around = (el) => el.assignedSlot || el.parentElement ||
    (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null);
  const isAriaHidden = (el) =>
    el !== null && (el.getAttribute('aria-hidden') === 'true' || isAriaHidden(around(el)));
  const text = (value) => value === null || value === undefined ? null : String(value).trim().replace(/\\s+/g, ' ').slice(0, 80);
  const labelOf = (el) => {
    const labelled = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    return text(el.getAttribute('aria-label') || labelled || el.getAttribute('placeholder') || '') || null;
  };
  return JSON.stringify(findAll('input, select, textarea').map((el) => {
    const form = el.form || null;
    return {
      control: el.getAttribute('${CONTROL_ATTRIBUTE}') || '',
      tag: el.tagName.toLowerCase(),
      type: el.tagName === 'INPUT' ? text(el.getAttribute('type') || 'text') : null,
      name: text(el.getAttribute('name')),
      id: text(el.getAttribute('id')),
      autocomplete: text(el.getAttribute('autocomplete')),
      isCardField: isCardField(el),
      label: labelOf(el),
      postsTo: form ? originOf(form.getAttribute('action') || location.href) : null,
      form: form ? forms.indexOf(form) : -1,
      isVisible: isVisible(el),
      isDisabled: el.disabled === true || el.readOnly === true,
      isAriaHidden: isAriaHidden(el),
      tabIndex: el.tabIndex,
    };
  }));
})()`;

const rawFieldSchema = z.object({
  control: z.string(),
  tag: z.string(),
  type: z.string().nullable(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  autocomplete: z.string().nullable(),
  isCardField: z.boolean(),
  label: z.string().nullable(),
  postsTo: z.string().nullable(),
  form: z.number(),
  isVisible: z.boolean(),
  isDisabled: z.boolean(),
  isAriaHidden: z.boolean(),
  tabIndex: z.number(),
});

const fieldsSchema = z.array(rawFieldSchema);

async function readOneFrame(frame: Frame): Promise<FrameFields> {
  const place = { origin: toOrigin(frame.url()), depth: measureDepth(frame) };

  try {
    const json = await readWithin<unknown>(frame.evaluate(FIELDS_SCRIPT));

    return { ...place, fields: fieldsSchema.parse(JSON.parse(String(json))) };
  } catch {
    return { ...place, fields: [] };
  }
}

function measureDepth(frame: Frame): number {
  const parent = frame.parentFrame();

  return parent === null ? 0 : measureDepth(parent) + 1;
}
