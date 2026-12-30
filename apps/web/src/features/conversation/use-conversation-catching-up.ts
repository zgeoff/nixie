import { useCatchingUp } from '../../system/live/use-catching-up.ts';

// Whether the page may still miss a new or a forgotten message, or how a turn ended.
export function useConversationCatchingUp(): boolean {
  const areMessagesLate = useCatchingUp('conversation.read-thread');
  const areTurnsLate = useCatchingUp('agent.transcript');

  return areMessagesLate || areTurnsLate;
}
