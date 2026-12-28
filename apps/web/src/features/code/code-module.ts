import type { WebModule } from '../../system/modules/types.ts';
import { CODE_RUN_OPERATION, CODE_RUN_SUBJECT_TYPE } from './constants.ts';
import { describeCodeFile } from './describe-code-file.ts';
import { ForgetRun } from './forget-run.tsx';
import { ForgottenRuns } from './forgotten-runs.tsx';
import { markCodeFiles } from './mark-code-files.ts';

// The programs nixie runs. They have no page of their own: a card shows one before it runs, and the
// Files page lists what each wrote.
export const codeModule: WebModule<'code'> = {
  name: 'code',
  watches: [
    { eventKindPrefix: 'code.file-sent', operations: ['code.read-sent'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['code.send'],
      operations: ['code.read-sent'],
    },
  ],

  // nixie keeps no name for a run, so a page shows its ID
  subjects: { types: [CODE_RUN_SUBJECT_TYPE], name: () => Promise.resolve(null) },
  describeFile: describeCodeFile,
  Provider: ForgottenRuns,
  SourceControl: ForgetRun,
  markFiles: markCodeFiles,
  erasingOperations: ['code.forget'],
  programOperations: [CODE_RUN_OPERATION],
};
