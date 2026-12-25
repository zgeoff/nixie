import type { OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { P, isMatching } from 'ts-pattern';
import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { CODE_RUN_OPERATION, CODE_RUN_SUBJECT_TYPE } from './constants.ts';

type ActionResult = OutputOf<'kernel.result'>['result'];

// What a forget means for the code runs. A file that a code run wrote goes with its whole run, and so
// does the action that ran it. A run that read a forgotten file loses what it printed.
export async function describeCodeForget(
  subject: SubjectRef,
  read: ReadAct,

  // the private result of the action, when you opened it on the page
  openedPrivateResult: ActionResult = null,
): Promise<ForgetDescription<'code'> | null> {
  if (subject.type === 'files.file') {
    return describeFileRun(subject.id, read);
  }

  if (subject.type === 'kernel.action') {
    return describeRunAction(subject.id, openedPrivateResult, read);
  }

  if (subject.type !== MESSAGE_SUBJECT_TYPE) {
    return null;
  }

  const brought = await read('files.list', { madeWith: subject, limit: 1 });

  return brought.files.length === 0
    ? null
    : describeAlone(
        'If a code run read one of the files it brought, what that run printed goes too. The files it wrote stay, and so does the full copy of a long output. They may still hold the words. To take the full copy too, forget the file first, on the Files page.',
      );
}

async function describeFileRun(fileID: string, read: ReadAct): Promise<ForgetDescription<'code'>> {
  const listed = await read('files.list', { file: fileID, limit: 1 });

  const madeWith = listed.files[0]?.madeWith ?? null;

  return madeWith?.type === CODE_RUN_SUBJECT_TYPE
    ? describeWholeRun(
        madeWith,
        'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
        read,
      )
    : describeAlone(
        'If a code run read it, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
      );
}

async function describeWholeRun(
  run: SubjectRef,

  // stands above the names of the files it wrote
  sentence: string,
  read: ReadAct,
): Promise<ForgetDescription<'code'>> {
  // The run is known, so a list that fails still leaves the right forget, and says so.
  const listed = await toSettledResult(read('files.list', { madeWith: run, limit: 100 }));

  const made = listed.status === 'fulfilled' ? listed.value : { files: [], next: null };
  const forget = { operation: 'code.forget', input: { run: run.id } } as const;

  // The list leaves out the full copy of a long output, which another code run may have read.
  if (listed.status === 'fulfilled' && made.files.length === 0) {
    const lines = [
      'nixie forgets the whole code run: its output, with the full copy of a long output.',
      'If another code run read that copy, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
    ];

    return { lines: lines.map((line) => ({ sentence: line, items: [] })), forget };
  }

  return {
    lines: [
      { sentence, items: made.files.map((file) => formatFileName(file.name)) },
      ...(made.next === null ? [] : [{ sentence: 'It wrote more files than these.', items: [] }]),
      ...(listed.status === 'fulfilled'
        ? []
        : [{ sentence: 'nixie could not list the files it wrote.', items: [] }]),
      {
        sentence:
          'If another code run read one of them, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
        items: [],
      },
    ],
    forget,
  };
}

function describeAlone(sentence: string): ForgetDescription<'code'> {
  return { lines: [{ sentence, items: [] }] };
}

// Only what came back from the action names the run. An action that is no code run, or never became
// one, takes nothing more with it.
async function describeRunAction(
  actionID: string,
  openedPrivateResult: ActionResult,
  read: ReadAct,
): Promise<ForgetDescription<'code'> | null> {
  // You can open private words before the code run ends, so an opened result may name no code run.
  const openedRun = pickRunID(openedPrivateResult);

  const [activity, contents] = await Promise.all([
    read('kernel.activity', { actionID }),
    openedRun === null ? toSettledResult(read('kernel.result', { actionID })) : null,
  ]);

  const [record] = activity.records;

  if (record?.operation !== CODE_RUN_OPERATION) {
    return null;
  }

  if (record.result === 'preparing') {
    return describeAlone(
      'This code run is still going. If it finishes before you forget it, any file it wrote and any full copy of a long output stay. To take them too, choose Keep, and forget it once it has finished.',
    );
  }

  if (record.result !== 'done') {
    return null;
  }

  const result = contents?.status === 'fulfilled' ? contents.value.result : null;
  const runID = openedRun ?? pickRunID(result);

  if (runID === null && isMatching({ isPrivate: true }, result)) {
    return describeAlone(
      'The result of this run is private, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. To take those too, choose Keep, press Show private, and then forget it.',
    );
  }

  // A result that names no run and didn't fail says nothing of what is gone.
  if (runID === null && result?.kind !== 'failed') {
    return describeAlone(
      "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
    );
  }

  if (runID === null) {
    return describeAlone(
      'The result of this run is gone already, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. If the run wrote a file, forget that file on the Files page to take those too.',
    );
  }

  return describeWholeRun(
    { type: CODE_RUN_SUBJECT_TYPE, id: runID },
    'nixie forgets the whole code run: its output, each message that sent one of its files, and every file it wrote:',
    read,
  );
}

function pickRunID(result: ActionResult): string | null {
  return isMatching({ kind: 'done', value: { kind: 'ran', run: P.string } }, result)
    ? result.value.run
    : null;
}
