import { parseJSONObject } from '@heynixie/log/records';
import type { BodyFieldsRequest } from './make-action-proposal-handler';

interface ProposedExpectations {
  readonly expectURL?: string | undefined;
  readonly expectWindow?: string | undefined;
}

// What a proposal's action hash covers beyond the call's input, as a request for a tool's own reader
export function toExpectations(
  payload: ProposedExpectations,
): Pick<BodyFieldsRequest, 'expectURL' | 'expectWindow'> {
  return {
    ...(payload.expectURL === undefined ? {} : { expectURL: payload.expectURL }),
    ...(payload.expectWindow === undefined
      ? {}
      : { expectWindow: parseJSONObject(payload.expectWindow) }),
  };
}
