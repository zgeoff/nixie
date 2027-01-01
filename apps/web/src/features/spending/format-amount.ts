import type { Shown } from './types.ts';

export function formatAmount(dollars: number, shown: Shown): string {
  const figure = formatFigure(dollars, 'USD', false);
  const conversion = formatConversion(dollars, shown);

  return conversion === null ? figure : `${figure}, ${conversion}`;
}

export function formatConversion(dollars: number, shown: Shown): string | null {
  if (shown === null || shown.rate === null) {
    return null;
  }

  const amount = dollars / Number(shown.rate.dollars);

  return formatFigure(amount, shown.currency, true);
}

// A conversion can be smaller than the smallest unit of that currency.
function formatFigure(amount: number, currency: string, approximate: boolean): string {
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });

  const unit = 10 ** -(format.resolvedOptions().maximumFractionDigits ?? 2);

  if (amount > 0 && amount < unit) {
    return `under ${format.format(unit)}`;
  }

  return approximate ? `about ${format.format(amount)}` : format.format(amount);
}
