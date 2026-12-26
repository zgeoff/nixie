import type { ToolVersion } from '../types.ts';
import type { CallIntent } from './types.ts';

export interface CallFacts {
  // The full name of the tool, such as garden.dig.
  readonly tool: string;

  // The tool as it stood when the call was let go, and what had changed by then since the call was made.
  readonly made: ToolVersion;
  readonly changed: CallIntent['changed'];

  // The changed tool that the user was told of and said yes to since, or null.
  readonly approved: ToolVersion | null;

  // The tool as it stands, or null once nixie offers it no more.
  readonly current: ToolVersion | null;

  // Whether the arguments fit the form as it stands.
  readonly isFitting: boolean;
}

export type CallStep =
  | { readonly kind: 'send' }
  | { readonly kind: 'refuse'; readonly reason: string }
  | { readonly kind: 'ask'; readonly sentence: string };

// What a call does once it may leave. It goes only to a tool that somebody allowed it to go to.
export function pickCallStep(facts: CallFacts): CallStep {
  const current = facts.current;
  const tool = facts.tool;

  if (current === null) {
    return { kind: 'refuse', reason: `${tool} is gone, so nixie sent nothing` };
  }

  if (current === facts.approved || (current === facts.made && facts.changed === null)) {
    return { kind: 'send' };
  }

  if (facts.changed === 'address' || toPlace(current) !== toPlace(facts.made)) {
    return {
      kind: 'refuse',
      reason: `the server of ${tool} is at another address since this call was made, so nixie sent nothing`,
    };
  }

  return facts.isFitting
    ? {
        kind: 'ask',
        sentence: `${tool} changed after this call was made. Run it as it is now?`,
      }
    : {
        kind: 'refuse',
        reason: `${tool} changed after this call was made and takes other input now, so nixie sent nothing`,
      };
}

function toPlace(version: ToolVersion): string {
  return version.slice(0, version.indexOf('-'));
}
