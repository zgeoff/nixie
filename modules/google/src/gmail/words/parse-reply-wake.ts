const LENGTH = /^(?<count>[1-9]\d{0,6})(?<unit>ms|[smhd])$/u;
const DAY_MS = 24 * 60 * 60_000;

const UNIT_MS = new Map([
  ['ms', 1],
  ['s', 1000],
  ['m', 60_000],
  ['h', 60 * 60_000],
  ['d', DAY_MS],
]);

const SHORTEST_MS = 60_000;
const LONGEST_MS = 3650 * DAY_MS;

// How long a reply wakes whoever sent the mail, from 1m to 3650d, or null for a text that says no such
// time.
export function parseReplyWake(text: string): number | null {
  const groups = LENGTH.exec(text)?.groups;
  const unitMs = UNIT_MS.get(groups?.['unit'] ?? '');

  if (unitMs === undefined) {
    return null;
  }

  const lengthMs = Number(groups?.['count']) * unitMs;

  return lengthMs >= SHORTEST_MS && lengthMs <= LONGEST_MS ? lengthMs : null;
}
