import type { InputOf, OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct, WebModule } from '../../system/modules/types.ts';
import type { NixieClient } from '../../system/types.ts';

export interface FilesPagePart {
  readonly files: OutputOf<'files.list'>['files'];
  readonly next: number | null;

  // the files that the assistant sent to the user
  readonly sent: ReadonlySet<string>;
}

// One page of the files, with the ones that were sent to the user, as the module that sends says.
export async function readFilesPage(
  nixie: NixieClient,
  modules: readonly WebModule<string>[],
  input: InputOf<'files.list'>,
): Promise<FilesPagePart> {
  const read: ReadAct = (name, given) => runRead(nixie, name, given);

  const listed = await read('files.list', input);

  const fileIDs = listed.files.map((file) => file.file);

  const sent =
    fileIDs.length === 0
      ? []
      : await Promise.all(
          modules.map((module) => module.readSentFiles?.(fileIDs, read) ?? Promise.resolve([])),
        );

  return { files: listed.files, next: listed.next, sent: new Set(sent.flat()) };
}
