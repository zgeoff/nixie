import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';

export function describeConversationFile(file: ListedFile): Promise<FileOrigin | null> {
  const origin =
    file.threadID === CONVERSATION_THREAD_ID ? { label: 'From the conversation', to: '/' } : null;

  return Promise.resolve(origin);
}
