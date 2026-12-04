import type { JSONObject } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { AccountExpectation } from './account-tool-options';

export interface ExpectedCall {
  readonly tool: string;
  readonly input: JSONObject;
  readonly host: string;
  readonly expectation: AccountExpectation;
  readonly account: string;
}

// The hash the queue holds the call's action under, which the tool rebuilds in its prepare step from
// the same parts: the tool, its input, its destination and the page and entry it read
export function buildExpectedHash(call: ExpectedCall): string {
  return buildActionHash({
    tool: call.tool,
    input: call.input,
    destinations: [call.host.normalize('NFC')],
    deadlineAt: null,
    expectURL: call.expectation.url,
    expectWindow: buildExpectedWindow(call),
  });
}

// The window the action hash covers, so an approval holds for this origin and this version of the
// entry alone
export function buildExpectedWindow(call: ExpectedCall): JSONObject {
  return {
    account: call.account,
    origin: call.expectation.origin,
    entryVersion: call.expectation.version,
    ...(call.expectation.group === null ? {} : { group: call.expectation.group }),
  };
}
