import type { WebModule } from '../../system/modules/types.ts';
import { CODE_RUN_OPERATION, CODE_RUN_SUBJECT_TYPE } from './constants.ts';
import { describeCodeFile } from './describe-code-file.ts';
import { describeCodeForget } from './describe-code-forget.ts';
import { readSentFiles } from './read-sent-files.ts';

// The programs nixie runs. They have no page of their own: a card shows one before it runs, and the
// Files page lists what each wrote.
export const codeModule: WebModule<'code'> = {
  name: 'code',

  // a page of the list of files says which were sent to you
  watches: [{ eventKindPrefix: 'code.file-sent', operations: ['files.list'] }],

  // nixie keeps no name for a run, so a page shows its ID
  subjects: { types: [CODE_RUN_SUBJECT_TYPE], name: () => Promise.resolve(null) },
  describeForget: describeCodeForget,
  describeFile: describeCodeFile,
  readSentFiles,
  erasingOperations: ['code.forget'],
  programOperations: [CODE_RUN_OPERATION],
};
