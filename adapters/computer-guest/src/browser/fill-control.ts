import type { GuestAsk } from '@heynixie/computer-wire';
import type { ElementHandle } from 'playwright-core';
import { ACTION_LIMIT_MS } from './constants.ts';

export type FillAsk = Pick<Extract<GuestAsk, { kind: 'fill' }>, 'expect' | 'value' | 'isSubmitted'>;

const LIMIT = { timeout: ACTION_LIMIT_MS } as const;

// Puts a value into one control, and presses Enter in it when the ask says so.
export async function fillControl(element: ElementHandle, ask: FillAsk): Promise<void> {
  await (ask.expect.role === 'combobox'
    ? writeChoice(element, ask.value)
    : element.fill(ask.value, LIMIT));

  if (ask.isSubmitted) {
    await element.press('Enter', LIMIT);
  }
}

// An option of a list, as far as its words go.
interface Labelled {
  readonly label: string;
}

// Picks an option of a list by the words it shows, or by its own value when no words match.
async function writeChoice(element: ElementHandle, value: string): Promise<void> {
  const isList = await element.evaluate((held) => 'options' in held);

  if (!isList) {
    await element.fill(value, LIMIT);

    return;
  }

  const labels = await element.$$eval('option', (options: readonly Labelled[]) =>
    options.map((option) => option.label.trim()),
  );

  const choice = labels.includes(value.trim()) ? { label: value.trim() } : { value };

  await element.selectOption(choice, LIMIT);
}
