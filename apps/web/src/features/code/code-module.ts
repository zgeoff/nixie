import type { WebModule } from '../../system/modules/types.ts';
import { describeCodeFile } from './describe-code-file.ts';

// The programs nixie runs. They have no page of their own: a card shows one before it runs, and the
// Files page lists what each wrote.
export const codeModule: WebModule = {
  name: 'code',
  describeFile: describeCodeFile,
  erasingOperations: ['code.forget'],
  programOperations: ['code.run'],
};
