import type { OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { P, isMatching } from 'ts-pattern';
import type {
  ForgetDescription,
  ForgetLine,
  ReadAct,
  SubjectRef,
} from '../../system/modules/types.ts';
import {
  ACTION_SUBJECT_TYPE,
  CODE_RUN_OPERATION,
  CODE_RUN_SUBJECT_TYPE,
  FILE_SUBJECT_TYPE,
  MESSAGE_SUBJECT_TYPE,
} from './constants.ts';

type ActionResult = OutputOf<'kernel.result'>['result'];

// What a forget means for nixie's files. A file that a code run wrote goes with its whole run, and so
// does the action that ran it. A message takes only the files it brought.
export async function describeFileForget(
  subject: SubjectRef,
  read: ReadAct,

  // what came back from the action, when you opened its private words on the page
  openedResult: ActionResult = null,
): Promise<ForgetDescription | null> {
  if (subject.type === FILE_SUBJECT_TYPE) {
    const [file, hasImported] = await Promise.all([
      readFile(subject.id, read),
      mayHaveImportedRuns(read),
    ]);

    return describeOneFile(file?.madeWith ?? null, hasImported, read);
  }

  if (subject.type === ACTION_SUBJECT_TYPE) {
    return describeCodeRunAction(subject.id, openedResult, read);
  }

  return subject.type === MESSAGE_SUBJECT_TYPE ? describeMessageFiles(subject.id, read) : null;
}

type FileFacts = OutputOf<'files.list'>['files'][number];

async function readFile(fileID: string, read: ReadAct): Promise<FileFacts | null> {
  const listed = await read('files.list', { file: fileID, limit: 1 });

  return listed.files[0] ?? null;
}

// A read that fails counts as yes, so the line never goes unsaid.
async function mayHaveImportedRuns(read: ReadAct): Promise<boolean> {
  const imported = await toSettledResult(read('code.read-imported', {}));

  return imported.status === 'rejected' || imported.value.hasImported;
}

function describeOneFile(
  madeWith: SubjectRef | null,
  hasImported: boolean,
  read: ReadAct,
): Promise<ForgetDescription | null> {
  if (madeWith?.type !== CODE_RUN_SUBJECT_TYPE) {
    const source =
      madeWith?.type === MESSAGE_SUBJECT_TYPE ? 'The message that brought it' : 'What it came from';

    const sentences = [
      'Each message in which nixie sent it goes too.',
      'If a code run read it, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
      ...(hasImported ? ['A code run from version 1 that read it may keep what it printed.'] : []),
      ...(madeWith === null ? [] : [`${source} stays.`]),
    ];

    return Promise.resolve({
      lines: sentences.map((sentence) => ({ sentence, items: [] })),
    });
  }

  return describeWholeRun(
    madeWith,
    {
      sentence:
        'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
      hasImported,
    },
    read,
  );
}

const IMPORTED_RUN_LINE: ForgetLine = {
  sentence: 'A code run from version 1 that read one of them may keep what it printed.',
  items: [],
};

interface WholeRunWords {
  // stands above the names of the files it wrote
  readonly sentence: string;
  readonly hasImported: boolean;
}

async function describeWholeRun(
  madeWith: SubjectRef,
  words: WholeRunWords,
  read: ReadAct,
): Promise<ForgetDescription> {
  // The run is known, so a list that fails still leaves the right forget, and says so.
  const listed = await toSettledResult(read('files.list', { madeWith, limit: 100 }));

  const made = listed.status === 'fulfilled' ? listed.value : { files: [], next: null };
  const forget = { operation: 'code.forget', input: { run: madeWith.id } } as const;

  // The list leaves out the full copy of a long output, which another code run may have read.
  if (listed.status === 'fulfilled' && made.files.length === 0) {
    const sentences = [
      'nixie forgets the whole code run: its output, with the full copy of a long output.',
      'If another code run read that copy, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
    ];

    return { lines: sentences.map((sentence) => ({ sentence, items: [] })), forget };
  }

  return {
    lines: [
      {
        sentence: words.sentence,
        items: made.files.map((file) => formatName(file)),
      },
      ...(made.next === null ? [] : [{ sentence: 'It wrote more files than these.', items: [] }]),
      ...(listed.status === 'fulfilled'
        ? []
        : [{ sentence: 'nixie could not list the files it wrote.', items: [] }]),
      {
        sentence:
          'If another code run read one of them, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words.',
        items: [],
      },
      ...(words.hasImported ? [IMPORTED_RUN_LINE] : []),
    ],
    forget,
  };
}

function formatName(file: Pick<FileFacts, 'name'>): string {
  return file.name ?? 'a file with a damaged record';
}

// Only what came back from the action names the run. An action that is no code run, or never became
// one, takes nothing more with it.
async function describeCodeRunAction(
  actionID: string,
  openedResult: ActionResult,
  read: ReadAct,
): Promise<ForgetDescription | null> {
  // You can open private words before the code run ends, so an opened result may name no code run.
  const openedRun = pickRunID(openedResult);

  const [activity, contents] = await Promise.all([
    read('kernel.activity', { actionID }),
    openedRun === null ? toSettledResult(read('kernel.result', { actionID })) : null,
  ]);

  const [record] = activity.records;

  if (record?.operation !== CODE_RUN_OPERATION) {
    return null;
  }

  if (record.result === 'preparing') {
    return describeActionAlone(
      'This code run is still going. If it finishes before you forget it, any file it wrote and any full copy of a long output stay. To take them too, choose Keep, and forget it once it has finished.',
    );
  }

  if (record.result !== 'done') {
    return null;
  }

  if (contents?.status === 'rejected') {
    return describeActionAlone(
      "nixie couldn't check what this run wrote, so its files may stay. You can forget them on the Files page.",
    );
  }

  const result = contents?.value.result ?? null;
  const runID = openedRun ?? pickRunID(result);

  if (runID === null && isMatching({ isPrivate: true }, result)) {
    return describeActionAlone(
      'The result of this run is private, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. To take those too, choose Keep, press Show private, and then forget it.',
    );
  }

  if (runID === null) {
    return describeActionAlone(
      'The result of this run is gone already, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. If the run wrote a file, forget that file on the Files page to take those too.',
    );
  }

  return describeWholeRun(
    { type: CODE_RUN_SUBJECT_TYPE, id: runID },
    {
      sentence:
        'nixie forgets the whole code run: its output, each message that sent one of its files, and every file it wrote:',

      // An imported code run ended before this one began, so it never read a file of this one.
      hasImported: false,
    },
    read,
  );
}

function pickRunID(result: ActionResult): string | null {
  return isMatching({ kind: 'done', value: { kind: 'ran', run: P.string } }, result)
    ? result.value.run
    : null;
}

function describeActionAlone(sentence: string): ForgetDescription {
  return { lines: [{ sentence, items: [] }] };
}

async function describeMessageFiles(
  messageID: string,
  read: ReadAct,
): Promise<ForgetDescription | null> {
  const messages = await read('conversation.read', { messageID });

  const fileIDs = messages.flatMap((message) =>
    message.messageID === messageID && message.state === 'present' ? (message.files ?? []) : [],
  );

  if (fileIDs.length === 0) {
    return null;
  }

  const [found, hasImported] = await Promise.all([
    Promise.all(fileIDs.map((fileID) => readFile(fileID, read))),
    mayHaveImportedRuns(read),
  ]);

  const files = found.filter((file) => file !== null);
  const brought = files.filter((file) => file.madeWith?.id === messageID);
  const others = files.filter((file) => file.madeWith?.id !== messageID);
  const written = others.filter((file) => file.madeWith?.type === CODE_RUN_SUBJECT_TYPE);
  const kept = others.filter((file) => file.madeWith?.type !== CODE_RUN_SUBJECT_TYPE);

  const lines = [
    buildLine(
      'The files it brought go too. A message in which nixie sent one of them stays, without the file:',
      brought,
    ),
    brought.length === 0
      ? null
      : {
          sentence:
            'If a code run read one of them, what that run printed goes too. The files it wrote stay, and so does the full copy of a long output. They may still hold the words. To take the full copy too, forget the file first, on the Files page.',
          items: [],
        },
    brought.length > 0 && hasImported ? IMPORTED_RUN_LINE : null,
    buildLine(
      'A code run wrote these files, and they stay with the run. To forget the run, forget one of them on the Files page:',
      written,
    ),
    buildLine('These files stay:', kept),
  ].filter((line) => line !== null);

  return lines.length === 0 ? null : { lines };
}

function buildLine(sentence: string, files: readonly FileFacts[]): ForgetLine | null {
  return files.length === 0 ? null : { sentence, items: files.map((file) => formatName(file)) };
}
