import { CODE_RUN_LIMITS } from './constants.ts';
import { buildForgetRun } from './operations/build-forget-run.ts';
import { buildReadFile } from './operations/build-read-file.ts';
import { buildRunCode } from './operations/build-run-code.ts';
import { buildSendFile } from './operations/build-send-file.ts';
import { makeCodeRunSlots } from './run/make-code-run-slots.ts';
import { codeProjection } from './state/code-projection.ts';
import { CODE_SCHEMA } from './state/code-schema.ts';
import type { Code, CodeOptions } from './types.ts';

// Code runs in sandboxes, and the files they write. Each run gets a fresh sandbox, which it
// destroys before it stores anything.
export function code(options: CodeOptions): Code {
  const plan = {
    sandboxes: options.sandboxes,
    image: options.image,
    clock: options.clock,
    slots: makeCodeRunSlots(CODE_RUN_LIMITS.runsAtOnce),
  };

  return {
    name: 'code',
    schema: CODE_SCHEMA,
    projections: [codeProjection],
    operations: {
      'code.run': buildRunCode(plan),
      'code.read-file': buildReadFile(),
      'code.send-file': buildSendFile(options.receiveFile),
      'code.forget': buildForgetRun(),
    },
  };
}
