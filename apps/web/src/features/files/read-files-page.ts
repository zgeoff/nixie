import type { InputOf, OutputOf } from '@heynixie/contract';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';

export interface FilesPagePart {
  readonly files: OutputOf<'files.list'>['files'];
  readonly next: number | null;

  // the files that the assistant sent to the user
  readonly sent: ReadonlySet<string>;
}

// One page of the files, with the ones that were sent to the user.
export async function readFilesPage(
  nixie: NixieClient,
  input: InputOf<'files.list'>,
): Promise<FilesPagePart> {
  const listed = await runRead(nixie, 'files.list', input);

  const sent = await readSent(
    nixie,
    listed.files.map((file) => file.file),
  );

  return { files: listed.files, next: listed.next, sent: new Set(sent) };
}

const UNMARKED_ENDINGS: ReadonlySet<string> = new Set(['unreachable', 'denied']);

async function readSent(
  nixie: NixieClient,
  fileIDs: readonly string[],
): Promise<readonly string[]> {
  if (fileIDs.length === 0) {
    return [];
  }

  try {
    const read = await runRead(nixie, 'code.read-sent', { fileIDs });

    return read.sent;
  } catch (error) {
    // An app with no code feature has no such read, and a rule of the user's may deny it. The list
    // then shows no mark. Any other failure fails the page, because a missing mark would go unseen.
    if (error instanceof ActionFailureError && UNMARKED_ENDINGS.has(error.result.kind)) {
      return [];
    }

    throw error;
  }
}
