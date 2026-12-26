import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { FILE_SUBJECT_TYPE } from './constants.ts';

// What a forget means for nixie's files. The module that owns what a file was made with adds what goes
// with that.
export function describeFileForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'files'> | null> {
  if (subject.type === FILE_SUBJECT_TYPE) {
    return describeOneFile(subject.id, read);
  }

  return subject.type === MESSAGE_SUBJECT_TYPE
    ? describeBroughtFiles(subject, read)
    : Promise.resolve(null);
}

async function describeOneFile(fileID: string, read: ReadAct): Promise<ForgetDescription<'files'>> {
  const listed = await read('files.list', { file: fileID, limit: 1 });

  const madeWith = listed.files[0]?.madeWith ?? null;

  const sentences = [
    'Each message in which nixie sent it goes too.',
    ...(madeWith?.type === MESSAGE_SUBJECT_TYPE ? ['The message that brought it stays.'] : []),
  ];

  return {
    lines: sentences.map((sentence) => ({ sentence, items: [] })),
    ...(madeWith === null ? {} : { madeWith }),
  };
}

async function describeBroughtFiles(
  message: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'files'> | null> {
  const brought = await read('files.list', { madeWith: message, limit: 100 });

  if (brought.files.length === 0) {
    return null;
  }

  return {
    lines: [
      {
        sentence:
          'The files it brought go too. A message in which nixie sent one of them stays, without the file:',
        items: brought.files.map((file) => formatFileName(file.name)),
      },
      ...(brought.next === null
        ? []
        : [{ sentence: 'It brought more files than these.', items: [] }]),
    ],
  };
}
