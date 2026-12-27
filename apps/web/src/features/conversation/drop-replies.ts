import type { LiveConversation } from './apply-conversation-change.ts';
import { clearText } from './clear-text.ts';

export function dropReplies(
  state: LiveConversation,
  ids: ReadonlySet<string>,
  reopened = false,
): LiveConversation {
  return {
    ...state,
    replies: state.replies.filter(
      (reply) => !ids.has(reply.messageID) && !(reopened && reply.untilRead === true),
    ),
    endedTurns: state.endedTurns.map((ended) => {
      if (ended.messageID !== undefined && ids.has(ended.messageID)) {
        return { ...ended, text: '' };
      }

      return ended;
    }),
    turn:
      state.turn?.messageID !== undefined && ids.has(state.turn.messageID)
        ? clearText(state.turn)
        : state.turn,
  };
}
