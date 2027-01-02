import { formatPrices } from './format-prices.ts';
import type { ShownConnection, ShownProvider } from './types.ts';

// What a choice costs: its own rates where it has some, such as a call's, or else its model's.
export function formatChoicePrice(
  choice: ShownConnection['choices'][number],
  models: ShownProvider['models'],
): string {
  if (choice.rates.length === 0) {
    return formatPrices(models.find((model) => model.id === choice.model)?.prices ?? null);
  }

  return choice.rates
    .map((rate) =>
      rate.dollars === null
        ? `Unknown price per ${rate.unit}`
        : `$${String(rate.dollars)} per ${rate.unit}`,
    )
    .join(' · ');
}
