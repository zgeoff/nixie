import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { conversationThreadID } from './constants.ts';

export function describeConversationFile(file: ListedFile): Promise<FileOrigin | null> {
  const origin =
    file.threadID === conversationThreadID ? { label: 'From the conversation', to: '/' } : null;

  return Promise.resolve(origin);
}
