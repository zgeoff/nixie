import type { OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { P, isMatching } from 'ts-pattern';
import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { ACTION_SUBJECT_TYPE, CODE_RUN_OPERATION, CODE_RUN_SUBJECT_TYPE } from './constants.ts';

// What a forget means for the code runs. A file that a code run wrote goes with its whole run, and so
// does the action that ran it. A run that read a forgotten file loses what it printed.
export async function describeCodeForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'code'> | null> {
  if (subject.type === ACTION_SUBJECT_TYPE) {
    return describeAction(subject.id, read);
  }

  if (subject.type === 'files.file') {
    const listed = await read('files.list', { file: subject.id, limit: 1 });

    const madeWith = listed.files[0]?.madeWith ?? null;

    if (madeWith?.type !== CODE_RUN_SUBJECT_TYPE) {
      return buildDescription(
        'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
      );
    }

    const made = await readMade(madeWith, read);

    // The run is known, so a list that fails still leaves the right forget, and says so.
    return describeRun(madeWith, 'Forgetting a file forgets the whole code run', made);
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

// Only what came back from the action names the run. An action that is no code run, or that never
// became one, takes nothing more with it.
async function describeAction(
  actionID: string,
  read: ReadAct,
): Promise<ForgetDescription<'code'> | null> {
  const activity = await read('kernel.activity', { actionID });

  const [record] = activity.records;

  if (record?.operation !== CODE_RUN_OPERATION) {
    return null;
  }

  if (record.result === 'preparing') {
    return buildDescription(
      'This code run is still going. If it finishes before you forget it, any file it wrote and any full copy of a long output stay. To take them too, choose Keep, and forget it once it has finished.',
    );
  }

  if (record.result !== 'done') {
    return null;
  }

  const contents = await toSettledResult(read('kernel.result', { actionID }));

  const result = contents.status === 'fulfilled' ? contents.value.result : null;

  if (isMatching({ kind: 'done', value: { kind: 'ran', run: P.string } }, result)) {
    const run = { type: CODE_RUN_SUBJECT_TYPE, id: result.value.run };

    const made = await readMade(run, read);

    // No file comes back, so the whole run goes only when the confirmation can name its files.
    if (made !== null) {
      return describeRun(run, 'nixie forgets the whole code run', made);
    }
  }

  if (result?.kind !== 'failed') {
    return buildDescription(
      "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
    );
  }

  if (result.isPrivate === true) {
    return buildDescription(
      'The result of this run is private, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. To take those too, choose Keep, press Show private, and then forget it.',
    );
  }

  return buildDescription(
    'The result of this run is gone already, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. If the run wrote a file, forget that file on the Files page to take those too.',
  );
}

function buildDescription(sentence: string): ForgetDescription<'code'> {
  return { lines: [{ sentence, items: [] }] };
}

// The files that the run wrote, or null when the list did not load.
async function readMade(run: SubjectRef, read: ReadAct): Promise<OutputOf<'files.list'> | null> {
  const listed = await toSettledResult(read('files.list', { madeWith: run, limit: 100 }));

  return listed.status === 'fulfilled' ? listed.value : null;
}

function describeRun(
  run: SubjectRef,

  // the start of the sentence that says what goes
  opening: string,

  // null when the list of its files did not load
  made: OutputOf<'files.list'> | null,
): ForgetDescription<'code'> {
  return {
    lines: [
      {
        sentence: `${opening}: ${describeTaken(made)}.`,
        items: made?.files.map((file) => formatFileName(file.name)) ?? [],
      },
      ...(made === null || made.next === null
        ? []
        : [{ sentence: 'It wrote more files than these.', items: [] }]),
      ...(made === null
        ? [{ sentence: 'nixie could not list the files it wrote.', items: [] }]
        : []),
      { sentence: "The program and the captions stay in nixie's own record.", items: [] },
    ],
    forget: { operation: 'code.forget', input: { run: run.id } },
  };
}

// null when the list of its files did not load
function describeTaken(made: OutputOf<'files.list'> | null): string {
  if (made === null || made.next !== null) {
    return 'its output and all of its files';
  }

  return made.files.length === 0
    ? 'its output'
    : `its output and all ${String(made.files.length)} of its files`;
}
