import type { Shown } from './types.ts';

// Dollars, with about how much that is in the second currency, such as "$14.10, about €13.01". With
// no rate the dollars stand alone.
export function formatAmount(dollars: number, shown: Shown): string {
  const figure = formatFigure(dollars, 'USD');
  const currency = shown?.currency ?? null;
  const dollarsForOne = Number(shown?.rate?.dollars);

  return currency === null || !(dollarsForOne > 0)
    ? figure
    : `${figure}, about ${formatFigure(dollars / dollarsForOne, currency)}`;
}

const CENT = 0.01;

// An amount that would round to nothing still cost something.
function formatFigure(amount: number, currency: string): string {
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });

  return amount > 0 && amount < CENT ? `under ${format.format(CENT)}` : format.format(amount);
}
