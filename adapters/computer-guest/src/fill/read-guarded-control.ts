import type { ElementHandle, Frame } from 'playwright-core';
import { z } from 'zod';
import { ELEMENT_SCRIPT } from '../page/element-script.ts';
import { toOrigin } from '../page/to-origin.ts';

const readingSchema = z.object({
  isConnected: z.boolean(),
  text: z.string(),
  identity: z.string(),
});

const identitySchema = z.object({
  tag: z.string(),
  type: z.string(),
  autocomplete: z.string(),
  postsTo: z.string().nullable(),
});

// Where a control sits on the page.
export interface PlacedControl {
  readonly control: string;
  readonly frame: Frame;
  readonly element: ElementHandle;
}

// A control of a fill, with what must stay the same about it until the submit.
export interface GuardedControl extends PlacedControl {
  readonly text: string;

  // what the page says the control is, as one text that a later reading is compared with
  readonly identity: string;
  readonly facts: z.infer<typeof identitySchema>;

  // of its frame, as the browser says it, because a page can change what its own scripts read
  readonly origin: string;
}

// Functions that say what a control is, for the scripts of a fill. The check of a control and the
// write into it use the same ones, in one run of a script, so nothing changes between the two.
export const IDENTITY_SCRIPT = `
  ${ELEMENT_SCRIPT}
  const textOf = (el) => clean(el.innerText || '').trim().replace(/\\s+/g, ' ');
  const identityOf = (el) => {
    const pushes = (el.tagName === 'BUTTON' && !['button', 'reset'].includes((el.type || '').toLowerCase())) ||
      ['submit', 'image'].includes(kindOf(el));
    const form = formOf(el);
    const own = pushes ? el.getAttribute('formaction') : null;
    const action = own !== null ? own : form ? form.getAttribute('action') || '' : null;
    return JSON.stringify({
      tag: el.tagName,
      type: kindOf(el),
      autocomplete: (el.getAttribute('autocomplete') || '').trim().toLowerCase(),
      postsTo: action === null ? null : originOf(action),
      name: el.getAttribute('name'),
      id: el.getAttribute('id'),
    });
  };
`;

// Null for a control that has left its page, or whose frame has closed or moved.
export async function readGuardedControl(placed: PlacedControl): Promise<GuardedControl | null> {
  // An element lives no longer than its document, so a reading that comes back after this is of the
  // page at this address.
  const origin = toOrigin(placed.frame.url());

  try {
    const json = await runOnElement(
      placed,
      `(el) => {
        ${IDENTITY_SCRIPT}
        return JSON.stringify({ isConnected: el.isConnected, text: textOf(el), identity: identityOf(el) });
      }`,
    );

    const reading = readingSchema.parse(JSON.parse(String(json)));
    const facts = identitySchema.parse(JSON.parse(reading.identity));

    return reading.isConnected
      ? {
          control: placed.control,
          frame: placed.frame,
          element: placed.element,
          text: reading.text,
          identity: reading.identity,
          facts,
          origin,
        }
      : null;
  } catch {
    return null;
  }
}

// Runs a function of the page's own language on an element. A script string runs as an expression,
// so it makes the function that then takes the element.
async function runOnElement(placed: PlacedControl, script: string): Promise<unknown> {
  const made = await placed.frame.evaluateHandle<(element: unknown) => unknown>(script);

  try {
    return await made.evaluate((run, held) => run(held), placed.element);
  } finally {
    await made.dispose();
  }
}
