import { toSettledResult } from '@zgeoff/std';
import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { CODE_RUN_SUBJECT_TYPE } from './constants.ts';

// What a forget means for the code runs. A file that a code run wrote goes with its whole run, and a
// run that read a forgotten file loses what it printed.
export async function describeCodeForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'code'> | null> {
  if (subject.type === 'files.file') {
    const listed = await read('files.list', { file: subject.id, limit: 1 });

    const madeWith = listed.files[0]?.madeWith ?? null;

    return madeWith?.type === CODE_RUN_SUBJECT_TYPE
      ? describeRun(madeWith, read)
      : buildDescription(
          'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
        );
  }

  if (subject.type !== MESSAGE_SUBJECT_TYPE) {
    return null;
  }

  const brought = await read('files.list', { madeWith: subject, limit: 1 });

  return brought.files.length === 0
    ? null
    : buildDescription(
        'If a code run read one of the files it brought, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
      );
}

async function describeRun(run: SubjectRef, read: ReadAct): Promise<ForgetDescription<'code'>> {
  // The run is known, so a list that fails still leaves the right forget, and says so.
  const listed = await toSettledResult(read('files.list', { madeWith: run, limit: 100 }));

  const made = listed.status === 'fulfilled' ? listed.value : { files: [], next: null };

  return {
    lines: [
      {
        sentence:
          'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
        items: made.files.map((file) => formatFileName(file.name)),
      },
      ...(made.next === null ? [] : [{ sentence: 'It wrote more files than these.', items: [] }]),
      ...(listed.status === 'fulfilled'
        ? []
        : [{ sentence: 'nixie could not list the files it wrote.', items: [] }]),
      {
        sentence:
          'If another code run read one of them, that run loses what it printed. The files that it wrote stay, and may still hold the words.',
        items: [],
      },
    ],
    forget: { operation: 'code.forget', input: { run: run.id } },
  };
}

function buildDescription(sentence: string): ForgetDescription<'code'> {
  return { lines: [{ sentence, items: [] }] };
}
