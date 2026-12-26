import type { AskReason, AskingOperation } from '../propose/collect-grant-changes.ts';

const REASONS: Readonly<Record<AskReason, string>> = {
  'always-asks': 'it asks every time',
  'never-standing': 'no standing rule may cover it',
  'ask-rule': 'an ask rule that reads the call can still ask',
  'deny-rule': 'a deny rule that reads the call can still refuse it',
};

// Each operation that may still ask, with why, on one line of a card.
export function renderMayStillAsk(asking: readonly AskingOperation[]): string {
  return asking.map((one) => `${one.operation}: ${REASONS[one.reason]}`).join('; ');
}
