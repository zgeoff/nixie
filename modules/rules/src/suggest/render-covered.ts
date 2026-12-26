// How many approvals a suggestion counts, and their days on the zone's calendar, such as "3 approvals:
// 2, 9 and 11 December".
export function renderCovered(approvedAtMs: readonly number[], zone: string): string {
  const sorted = approvedAtMs.toSorted((left, right) => left - right);
  const months = Map.groupBy(sorted, (atMs) => formatPart(atMs, zone, { month: 'long' }));

  const listed = [...months].map(([month, times]) => {
    const days = [...new Set(times.map((atMs) => formatPart(atMs, zone, { day: 'numeric' })))];

    return `${joinAnd(days)} ${month}`;
  });

  return `${String(approvedAtMs.length)} approvals: ${listed.join(', ')}`;
}

function formatPart(atMs: number, zone: string, part: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-GB', { ...part, timeZone: zone }).format(new Date(atMs));
}

function joinAnd(items: readonly string[]): string {
  const last = items.at(-1) ?? '';

  return items.length <= 1 ? last : `${items.slice(0, -1).join(', ')} and ${last}`;
}
