import { useCatchingUp } from '../../system/live/use-catching-up.ts';

// Whether the page may still miss a new or a forgotten message, or how a turn ended.
export function useConversationCatchingUp(isOrdinary = false): boolean {
  const operation = isOrdinary ? 'conversation.read-thread' : 'conversation.read';
  const areMessagesLate = useCatchingUp(operation);
  const areTurnsLate = useCatchingUp('agent.transcript');

  return areMessagesLate || areTurnsLate;
}
