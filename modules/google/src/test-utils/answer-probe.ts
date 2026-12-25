import { PROBE_REQUESTS } from '../checks/probe-requests.ts';
import { PERMISSIONS } from '../constants.ts';
import type { StandInAnswer, StandInRequest } from './types.ts';

// The four cheap reads of the daily check, which list nothing.
export function answerProbe(request: StandInRequest): StandInAnswer | null {
  const permission = PERMISSIONS.find((one) => PROBE_REQUESTS[one].url === request.address);

  return permission === undefined || request.method !== 'GET'
    ? null
    : { permission, answer: () => Response.json({ items: [] }) };
}
