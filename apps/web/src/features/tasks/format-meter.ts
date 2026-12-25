// What a run used of a meter, with its limit when it has one: 3 of 40 turns.
export function formatMeter(
  meter: 'turns' | 'dollars',
  used: number,
  limit: number | null,
): string {
  const usedText = meter === 'turns' ? String(used) : formatDollars(used);
  const unit = meter === 'turns' ? ` ${(limit ?? used) === 1 ? 'turn' : 'turns'}` : '';

  if (limit === null) {
    return `${usedText}${unit}`;
  }

  return `${usedText} of ${meter === 'turns' ? String(limit) : formatDollars(limit)}${unit}`;
}

function formatDollars(dollars: number): string {
  return `$${dollars.toFixed(2)}`;
}
