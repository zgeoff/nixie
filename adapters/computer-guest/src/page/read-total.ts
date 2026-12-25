import type { PageTotal } from '@heynixie/computer-wire';
import type { Frame } from 'playwright-core';
import { z } from 'zod';
import { CONTROL_ATTRIBUTE } from '../browser/constants.ts';
import { DOLLAR_MARK, parseMoneyTotal } from '../money/build-money-total.ts';
import { findPageTotal } from './find-page-total.ts';

interface AmountElements {
  // the text of each element, then of the elements around it, nearest first
  readonly texts: unknown;

  // names the element at an index, and answers with the name it now has
  readonly name: (index: number, control: string) => string;
}

// Lists the smallest elements that show a number, each with no element in it that shows as much, and
// the texts of 5 elements up from each, where its label may be.
const AMOUNTS_SCRIPT = `(() => {
  const textOf = (el) => String(el.innerText || '').trim().replace(/[^\\S\\n]+/g, ' ').slice(0, 1000);
  const digits = (el) => String(el.innerText || '').replace(/\\D/g, '');
  const elements = [...(document.body ? document.body.querySelectorAll('*') : [])]
    .filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim() !== ''))
    .filter((el) => digits(el) !== '' && ![...el.children].some((child) => digits(child) === digits(el)))
    .slice(0, 1000);
  const textsAround = (el) => {
    const texts = [];
    for (let around = el; around && texts.length < 5; around = around.parentElement) texts.push(textOf(around));
    return texts;
  };
  return {
    texts: elements.map(textsAround),
    name: (index, control) => {
      const own = elements[index].getAttribute('${CONTROL_ATTRIBUTE}');
      if (own !== null) return own;
      elements[index].setAttribute('${CONTROL_ATTRIBUTE}', control);
      return control;
    },
  };
})()`;

const textsSchema = z.array(z.array(z.string()));

// Finds the checkout's total and the element that shows it, and names that element as a control
// unless it is one already. Null when the page shows no total that names a single amount.
export async function readTotal(frame: Frame, nextControl: string): Promise<PageTotal | null> {
  const text: unknown = await frame.evaluate("document.body ? document.body.innerText : ''");

  const total = typeof text === 'string' ? findPageTotal(text) : null;
  const money = total === null ? null : parseMoneyTotal(total);

  if (total === null || money === null) {
    return null;
  }

  const elements = await frame.evaluateHandle<AmountElements>(AMOUNTS_SCRIPT);

  try {
    const read = await elements.evaluate((held) => held.texts);

    const texts = textsSchema.parse(read);
    const index = pickTotalIndex(texts, total);

    if (index === null) {
      return null;
    }

    const control = await elements.evaluate(
      (held, named) => held.name(named.index, named.control),
      {
        index,
        control: nextControl,
      },
    );

    const currency = money.currency === DOLLAR_MARK ? null : money.currency;

    return { control, text: texts[index]?.[0] ?? '', amount: money.amount, currency };
  } finally {
    await elements.dispose();
  }
}

// The element whose own text, or the text nearest around it, reads as the page's total. An item or
// a subtotal of the same amount needs more of the page around it before a label counts.
export function pickTotalIndex(
  texts: readonly (readonly string[])[],
  total: string,
): number | null {
  const distances = texts.map((around, index) => ({
    index,
    distance: around.findIndex((text) => findPageTotal(text) === total),
  }));

  const [nearest] = distances
    .filter((one) => one.distance !== -1)
    .toSorted((first, second) => first.distance - second.distance);

  return nearest?.index ?? null;
}
