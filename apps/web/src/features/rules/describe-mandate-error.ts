import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

const LEAD = 'The mandate did not start.';

// Why a mandate did not start, with each time on the clock of nixie's zone. The refusal's own message
// tells the assistant how to propose again, so the page words it for whoever fills in the form.
export function describeMandateError(error: unknown, zone: string): string {
  const reason =
    error instanceof ActionFailureError && error.result.kind === 'refused'
      ? describeRefusal(error.result.refusal, zone)
      : null;

  return reason === null ? describePressError(LEAD, error) : `${LEAD} ${reason}`;
}

function describeRefusal(refusal: unknown, zone: string): string | null {
  const code = pickField(refusal, 'code');
  const nowMs = pickField(refusal, 'nowMs');
  const maxHours = pickField(refusal, 'maxHours');
  const latestAtMs = pickField(refusal, 'latestAtMs');
  const faults = pickField(refusal, 'faults');

  if (code === 'expires_past' && typeof nowMs === 'number') {
    return `The end must be later than now, ${formatTime(nowMs, zone)}.`;
  }

  if (
    code === 'expires_beyond_max' &&
    typeof maxHours === 'number' &&
    typeof latestAtMs === 'number'
  ) {
    return `A mandate lasts at most ${maxHours} hours. The latest end you can set now is ${formatTime(latestAtMs, zone)}.`;
  }

  if (code === 'zone_unknown') {
    return "nixie doesn't know your time zone now, so it can't tell when midnight is. Set an end.";
  }

  return code === 'invalid_condition' && Array.isArray(faults)
    ? `nixie can't use a condition: ${faults.join('; ')}.`
    : null;
}

function formatTime(atMs: number, zone: string): string {
  const words = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(atMs));

  return `${words} (${zone})`;
}
