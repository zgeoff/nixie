import { pickUnsentState } from './pick-unsent-state.ts';
import type { UnsentView } from './pick-unsent-state.ts';
import type { UnsentMessage } from './types.ts';

export type NextStep =
  | { readonly kind: 'none' }
  | { readonly kind: 'wait'; readonly untilMs: number }
  | { readonly kind: 'look' | 'upload' | 'post'; readonly message: UnsentMessage };

// What to do next for the messages about one thing, given in the order you wrote them. The first
// that can still go decides, so none overtakes it, and one that waits for you stops no other. nixie
// is asked about those too, because you may have approved or forgotten one since.
export function pickNextStep(messages: readonly UnsentMessage[], view: UnsentView): NextStep {
  const next = pickSendStep(messages, view);

  if (next.kind !== 'none' && next.kind !== 'wait') {
    return next;
  }

  let pending = next;

  for (const message of messages) {
    if (
      message.refusal === null ||
      message.sessionID !== view.sessionID ||
      view.looked.has(message.clientActionID)
    ) {
      continue;
    }

    if (message.retryAtMs === null || message.retryAtMs <= view.nowMs) {
      return { kind: 'look', message };
    }

    if (pending.kind === 'none' || message.retryAtMs < pending.untilMs) {
      pending = { kind: 'wait', untilMs: message.retryAtMs };
    }
  }

  return pending;
}

function pickSendStep(messages: readonly UnsentMessage[], view: UnsentView): NextStep {
  const message = messages.find((candidate) => pickUnsentState(candidate, view) === 'waiting');

  if (message === undefined) {
    return { kind: 'none' };
  }

  if (message.retryAtMs !== null && message.retryAtMs > view.nowMs) {
    return { kind: 'wait', untilMs: message.retryAtMs };
  }

  if (!view.looked.has(message.clientActionID)) {
    return { kind: 'look', message };
  }

  const isUploadLeft = message.files.some((file) => file.uploadedAs === null);

  return { kind: isUploadLeft ? 'upload' : 'post', message };
}
