import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { CODE_RUN_LIMITS, RUN_SHORT_ID_PREFIX } from './constants.ts';
import { buildForgetRun } from './operations/build-forget-run.ts';
import { buildRunCode } from './operations/build-run-code.ts';
import { buildSendFile } from './operations/build-send-file.ts';
import { makeCodeRunSlots } from './run/make-code-run-slots.ts';
import { CODE_MIGRATIONS } from './schema/code-migrations.ts';
import { codeProjection } from './state/code-projection.ts';
import type { CodeOptions, CodeTables } from './types.ts';

// Code runs in sandboxes, and the files they write, which the files service keeps. Each run gets a
// fresh sandbox, which it destroys before it keeps anything. Each call builds its own kit, so every
// host installs a fresh code feature.
export function code(options: CodeOptions) {
  const kit = defineFeature<CodeTables>()({
    name: 'code',
    subjects: { run: { shortIDPrefix: RUN_SHORT_ID_PREFIX } },
    migrations: CODE_MIGRATIONS,
    uses: { files: files.use() },
  });

  const plan = {
    sandboxes: options.sandboxes,
    image: options.image,
    clock: options.clock,
    slots: makeCodeRunSlots(CODE_RUN_LIMITS.runsAtOnce),
    files: kit.uses.files,
  };

  return kit.feature({
    operations: {
      'code.run': kit.operation(buildRunCode(plan)),
      'code.send-file': kit.operation(
        buildSendFile({ deliver: options.deliver, files: kit.uses.files }),
      ),
      'code.forget': kit.operation(buildForgetRun()),
    },
    projections: [kit.projection(codeProjection)],
  });
}
