import type { OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { P, isMatching } from 'ts-pattern';
import type {
  ActionResult,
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

// What a forget means for nixie's files. A file that a code run wrote goes with its whole run, and so
// does the action that ran it. A message takes only the files it brought.
export async function describeFileForget(
  subject: SubjectRef,
  read: ReadAct,

  // what came back from the action, when you opened its private words on the page
  openedPrivateResult: ActionResult = null,
): Promise<ForgetDescription | null> {
  if (subject.type === FILE_SUBJECT_TYPE) {
    const file = await readFile(subject.id, read);

    return describeOneFile(file?.madeWith ?? null, read);
  }

  if (subject.type === ACTION_SUBJECT_TYPE) {
    return describeCodeRunAction(subject.id, openedPrivateResult, read);
  }

  return subject.type === MESSAGE_SUBJECT_TYPE ? describeMessageFiles(subject.id, read) : null;
}

type FileFacts = OutputOf<'files.list'>['files'][number];

async function readFile(fileID: string, read: ReadAct): Promise<FileFacts | null> {
  const listed = await read('files.list', { file: fileID, limit: 1 });

  return listed.files[0] ?? null;
}

function describeOneFile(
  madeWith: SubjectRef | null,
  read: ReadAct,
): Promise<ForgetDescription | null> {
  if (madeWith?.type !== CODE_RUN_SUBJECT_TYPE) {
    const source =
      madeWith?.type === MESSAGE_SUBJECT_TYPE ? 'The message that brought it' : 'What it came from';

    const sentences = [
      'Each message in which nixie sent it goes too.',
      'If a code run read it, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
      ...(madeWith === null ? [] : [`${source} stays.`]),
    ];

    return Promise.resolve({
      lines: sentences.map((sentence) => ({ sentence, items: [] })),
    });
  }

  return describeWholeRun(
    madeWith,
    'A code run wrote this file, so nixie forgets the whole run: its output, each message that sent one of its files, and every file it wrote:',
    read,
  );
}

// The lines and the forget of a code run, under the sentence that its files are listed after.
async function describeWholeRun(
  madeWith: SubjectRef,
  sentence: string,
  read: ReadAct,
): Promise<ForgetDescription> {
  // The run is known, so a list that fails still leaves the right forget, and says so.
  const listed = await toSettledResult(read('files.list', { madeWith, limit: 100 }));

  const made = listed.status === 'fulfilled' ? listed.value : { files: [], next: null };
  const forget = { operation: 'code.forget', input: { run: madeWith.id } } as const;

  if (listed.status === 'fulfilled' && made.files.length === 0) {
    return {
      // The list leaves out the full copy of a long output, which a message may have sent.
      lines: [
        {
          sentence:
            'nixie forgets the whole code run: what it printed, any full copy of a long output, and each message that sent one.',
          items: [],
        },
        {
          sentence:
            'If another code run read a full copy, that run loses what it printed. The files that it wrote stay, and may still hold the words.',
          items: [],
        },
      ],
      forget,
    };
  }

  return {
    lines: [
      {
        sentence,
        items: made.files.map((file) => formatName(file)),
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
  openedPrivateResult: ActionResult,
  read: ReadAct,
): Promise<ForgetDescription | null> {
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
    'nixie forgets the whole code run: its output, each message that sent one of its files, and every file it wrote:',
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

  const found = await Promise.all(fileIDs.map((fileID) => readFile(fileID, read)));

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
            'If a code run read one of them, the run loses what it printed. The files that the run wrote stay, and may still hold its words.',
          items: [],
        },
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
