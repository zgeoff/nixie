import type { Shown } from './types.ts';

// Dollars, with about how much that is in the second currency, such as "$14.10, about €13.01". With
// no rate the dollars stand alone.
export function formatAmount(dollars: number, shown: Shown): string {
  const figure = formatFigure(dollars, 'USD');

  if (shown === null || shown.rate === null) {
    return figure;
  }

  const amount = dollars / Number(shown.rate.dollars);
  const second = formatFigure(amount, shown.currency);

  return isUnderCent(amount) ? `${figure}, ${second}` : `${figure}, about ${second}`;
}

const CENT = 0.01;

// An amount that would round to nothing still cost something.
function formatFigure(amount: number, currency: string): string {
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });

  return isUnderCent(amount) ? `under ${format.format(CENT)}` : format.format(amount);
}

function isUnderCent(amount: number): boolean {
  return amount > 0 && amount < CENT;
}
