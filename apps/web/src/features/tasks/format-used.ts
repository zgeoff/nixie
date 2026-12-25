export interface Used {
  readonly turns: number;

  // null when nixie knows the price of no request
  readonly dollars: number | null;

  // how many requests have no known price
  readonly unpriced: number;
}

// What a run used so far: its turns, and what they cost or as much of it as nixie knows.
export function formatUsed(used: Used): string {
  return `${String(used.turns)} ${used.turns === 1 ? 'turn' : 'turns'} · ${formatCost(used)}`;
}

function formatCost(used: Used): string {
  if (used.dollars === null || (used.dollars === 0 && used.unpriced > 0)) {
    return 'cost unknown';
  }

  return used.unpriced === 0
    ? formatDollars(used.dollars)
    : `at least ${formatDollars(used.dollars)}`;
}

const CENT = 0.01;

// An amount below a cent shows its first digit, because it would round to nothing.
function formatDollars(dollars: number): string {
  const isTiny = dollars > 0 && dollars < CENT;

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    ...(isTiny ? { maximumSignificantDigits: 1 } : {}),
  }).format(dollars);
}
