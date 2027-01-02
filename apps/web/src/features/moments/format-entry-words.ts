import { describeSentMessage } from '../../system/messages/describe-sent-message.ts';
import type { WebModule } from '../../system/modules/types.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import type { MomentMessage } from './types.ts';

// What a message that you did not write says to you, in the words of the feature that sent it.
export function formatEntryWords(
  entry: MomentMessage | ThreadLogMessage,
  text: string,
  modules: readonly WebModule<string>[],
): string {
  const described =
    'sentBy' in entry && 'feature' in entry.sentBy
      ? describeSentMessage(modules, entry.sentBy.feature, text)
      : null;

  return formatOutsideText(described ?? text);
}
