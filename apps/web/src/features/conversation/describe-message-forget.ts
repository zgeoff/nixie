import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';

// The files that a message holds and didn't bring, such as one that nixie sent. They stay.
export async function describeMessageForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'conversation'> | null> {
  if (subject.type !== MESSAGE_SUBJECT_TYPE) {
    return null;
  }

  const messages = await read('conversation.read', { messageID: subject.id });

  const fileIDs = messages.flatMap((message) =>
    message.messageID === subject.id && message.state === 'present' ? (message.files ?? []) : [],
  );

  const listed = await Promise.all(
    fileIDs.map((fileID) => read('files.list', { file: fileID, limit: 1 })),
  );

  const kept = listed
    .flatMap((one) => one.files.slice(0, 1))
    .filter((file) => file.madeWith?.id !== subject.id);

  return kept.length === 0
    ? null
    : {
        lines: [
          {
            sentence: 'These files stay. To forget one too, forget it on the Files page:',
            items: kept.map((file) => formatFileName(file.name)),
          },
        ],
      };
}
