import { defineFeature } from '@heynixie/kernel';
import { messages } from '@heynixie/threads';
import { CODE_RUN_LIMITS } from './constants.ts';
import { buildForgetRun } from './operations/build-forget-run.ts';
import { buildReadFile } from './operations/build-read-file.ts';
import { buildRunCode } from './operations/build-run-code.ts';
import { buildSendFile } from './operations/build-send-file.ts';
import { CODE_MESSAGES } from './operations/code-messages.ts';
import { makeCodeRunSlots } from './run/make-code-run-slots.ts';
import { CODE_MIGRATIONS } from './schema/code-migrations.ts';
import { codeProjection } from './state/code-projection.ts';
import type { CodeOptions, CodeTables } from './types.ts';

// Code runs in sandboxes, and the files they write. Each run gets a fresh sandbox, which it
// destroys before it stores anything. Each call builds its own kit, so every host installs a fresh
// code feature.
export function code(options: CodeOptions) {
  const kit = defineFeature<CodeTables>()({
    name: 'code',
    subjects: { run: { shortIDPrefix: 'c' }, file: { shortIDPrefix: 'y' } },
    migrations: CODE_MIGRATIONS,
    uses: { threads: messages(CODE_MESSAGES) },
  });

  const plan = {
    sandboxes: options.sandboxes,
    image: options.image,
    clock: options.clock,
    slots: makeCodeRunSlots(CODE_RUN_LIMITS.runsAtOnce),
    homeThreadID: options.homeThreadID,
  };

  return kit.feature({
    operations: {
      'code.run': kit.operation(buildRunCode(plan)),
      'code.read-file': kit.operation(buildReadFile(options.homeThreadID)),
      'code.send-file': kit.operation(
        buildSendFile({ threads: kit.uses.threads, homeThreadID: options.homeThreadID }),
      ),
      'code.forget': kit.operation(buildForgetRun()),
    },
    projections: [kit.projection(codeProjection)],
  });
}
