export type ScriptedItem =
  | { readonly kind: 'call'; readonly callID: string; readonly topic: string }
  | { readonly kind: 'text'; readonly text: string };

// One model response the mock serves: its output items and the input tokens its usage reports.
export interface ScriptedReply {
  readonly items: readonly ScriptedItem[];
  readonly inputTokens: number;
}

export interface PickedReply {
  // null once the script has run out
  readonly reply: ScriptedReply | null;
  readonly rest: readonly ScriptedReply[];
}

// Takes the next reply off the script. A request that refuses parallel tool calls gets the first
// call of a reply that holds several, and the other calls wait for the next request, as the model
// API serves at most one call to such a request.
export function pickScriptedReply(
  script: readonly ScriptedReply[],
  allowsParallelCalls: boolean,
): PickedReply {
  const [next, ...rest] = script;

  if (!next) {
    return { reply: null, rest: [] };
  }
  const callIndex = next.items.findIndex((item) => item.kind === 'call');
  const callCount = next.items.filter((item) => item.kind === 'call').length;

  if (allowsParallelCalls || callCount < 2) {
    return { reply: next, rest };
  }
  const first = next.items.slice(0, callIndex + 1);
  const later = next.items.slice(callIndex + 1);

  return {
    reply: { items: first, inputTokens: next.inputTokens },
    rest: [{ items: later, inputTokens: next.inputTokens }, ...rest],
  };
}
