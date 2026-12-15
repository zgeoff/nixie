import type { ContentSource, JSONObject } from '@heynixie/log/records';
import { buildHiddenFields } from './build-hidden-fields';
import { resultCeilingChars } from './result-ceiling-chars';
import type { Settled, SettledOutcome } from './types';

interface MessageOptions {
  readonly source?: ContentSource;
  readonly isError?: boolean;
  readonly actionID?: string;
  readonly hidden?: JSONObject | undefined;

  // the reply fences the text as outside content
  readonly isOutside?: true;
}

export function buildMessage(
  outcome: SettledOutcome,
  fullMessage: string,
  messageOptions: MessageOptions = {},
): Settled {
  const message = cutMessage(fullMessage);

  return {
    outcome,
    actionID: messageOptions.actionID ?? null,
    sources: { message: messageOptions.source ?? 'owner_data' },
    content: buildHiddenFields({ message }, messageOptions.hidden),
    reply: {
      kind: 'text',
      text: message,
      isError: messageOptions.isError ?? true,
      ...(messageOptions.isOutside === true ? { isOutside: true as const } : {}),
    },
  };
}

// A message past the ceiling of a result is cut, with the full length at its end, so a long error
// of an outside service never reaches the model whole.
function cutMessage(message: string): string {
  if (message.length <= resultCeilingChars) {
    return message;
  }

  const total = message.length.toLocaleString('en-US');

  return `${message.slice(0, resultCeilingChars)}\n[the message was ${total} characters; the first ${resultCeilingChars.toLocaleString('en-US')} are shown]`;
}
