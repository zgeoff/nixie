import type { ElementHandle, Frame } from 'playwright-core';
import { z } from 'zod';
import { ELEMENT_SCRIPT } from '../page/element-script.ts';
import { readWithin } from '../screen/read-within.ts';
import { CONTROL_ATTRIBUTE } from './constants.ts';
import type { Tab } from './types.ts';

const factsSchema = z.object({
  role: z.string().nullable(),
  name: z.string(),
  address: z.string().nullable(),
  isPlainLink: z.boolean(),
  text: z.string(),
  isDisabled: z.boolean(),

  // whether a press submits a form
  isSubmit: z.boolean(),

  // whether the form it submits posts to another origin than the frame's own
  postsElsewhere: z.boolean(),

  // the origin that a press of it posts to, or null for a control in no form
  postsTo: z.string().nullable(),
});

export type ControlFacts = z.infer<typeof factsSchema>;

export interface FoundControl {
  readonly frame: Frame;
  readonly element: ElementHandle;
  readonly facts: ControlFacts;
}

// The one element of the page that holds a control's name, with what it reads as now. Null when it
// is gone, or when a page copied it so that nobody can tell which one was meant. Every later step
// uses this same element.
export async function readControl(tab: Tab, control: string): Promise<FoundControl | null> {
  const selector = `[${CONTROL_ATTRIBUTE}=${JSON.stringify(control)}]`;

  const perFrame = await Promise.all(
    tab.page.frames().map(async (frame) => {
      const search = frame.$$(selector);

      // A frame that is too busy to answer drops out. A page that is keeps the ask waiting until
      // nixie gives it up, because nobody can say yet whether the control is there.
      const elements = await (frame === tab.page.mainFrame()
        ? search.catch(() => null)
        : readWithin(search));

      return (elements ?? []).map((element) => ({ frame, element }));
    }),
  );

  const [only, ...others] = perFrame.flat();

  if (only === undefined || others.length > 0) {
    return null;
  }

  try {
    return { ...only, facts: await readControlFacts(only.frame, only.element) };
  } catch {
    return null;
  }
}

// A script string runs as an expression, so it makes the function that then takes the element. The
// attribute's own text holds the form's address, because a field named action hides the property.
const FACTS_SCRIPT = `(el) => {
  ${ELEMENT_SCRIPT}
  const control = readControl(el);
  const kind = (el.type || '').toLowerCase();
  const isSubmit = (el.tagName === 'BUTTON' && kind !== 'button' && kind !== 'reset') ||
    (el.tagName === 'INPUT' && (kind === 'submit' || kind === 'image'));
  const form = formOf(el);
  const own = isSubmit ? el.getAttribute('formaction') : null;
  const action = own !== null ? own : form ? form.getAttribute('action') || '' : null;
  const postsTo = action === null ? null : originOf(action);
  return JSON.stringify({
    role: control.role,
    name: control.name,
    address: control.address,
    isPlainLink: control.isPlainLink,
    text: clean(el.innerText || '').trim().replace(/[^\\S\\n]+/g, ' ').slice(0, 1000),
    isDisabled: el.disabled === true,
    isSubmit,
    postsElsewhere: postsTo !== null && postsTo !== location.origin,
    postsTo,
  });
}`;

async function readControlFacts(frame: Frame, element: ElementHandle): Promise<ControlFacts> {
  const read = await frame.evaluateHandle<(element: unknown) => unknown>(FACTS_SCRIPT);

  try {
    const json = await read.evaluate((readFacts, held) => readFacts(held), element);

    return factsSchema.parse(JSON.parse(String(json)));
  } finally {
    await read.dispose();
  }
}
