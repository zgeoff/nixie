import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import {
  CODE_RUN_LIMITS,
  CODE_RUN_SANDBOX_LIMITS,
  RUN_SHORT_ID_PREFIX,
  SEND_SHORT_ID_PREFIX,
} from './constants.ts';
import { buildForgetRun } from './operations/build-forget-run.ts';
import { buildReadSent } from './operations/build-read-sent.ts';
import { buildRunCode } from './operations/build-run-code.ts';
import { buildSendFile } from './operations/build-send-file.ts';
import { fileSent } from './operations/file-sent.ts';
import { CODE_MIGRATIONS } from './schema/code-migrations.ts';
import { codeProjection } from './state/code-projection.ts';
import type { CodeOptions, CodeTables } from './types.ts';

// Code runs in sandboxes, and the files they write, which the files service keeps. Each run gets a
// fresh sandbox with no network, which it closes before it keeps anything. A run past the slots is
// refused at once. Each call builds its own kit, so every host installs a fresh code feature.
export function code(options: CodeOptions) {
  const runs =
    options.image === null
      ? null
      : sandboxes.disposable({
          name: 'run',
          image: options.image,
          limits: CODE_RUN_SANDBOX_LIMITS,
          slots: CODE_RUN_LIMITS.runsAtOnce,
          whenFull: 'refuse',
        });

  const kit = defineFeature<CodeTables>()({
    name: 'code',
    subjects: {
      run: { shortIDPrefix: RUN_SHORT_ID_PREFIX },
      send: { shortIDPrefix: SEND_SHORT_ID_PREFIX },
    },
    migrations: CODE_MIGRATIONS,
    uses: {
      files: files.use(),
      messages: threads.messages.use({ sent: fileSent }),
      ...(runs === null ? {} : { runs }),
    },
  });

  const plan = {
    runs,
    clock: options.clock,
    files: kit.uses.files,
    onFailure: options.onFailure,
  };

  return kit.feature({
    about: 'run a short program in a sandbox.',
    operations: {
      'code.run': kit.operation(buildRunCode(plan)),
      'code.send-file': kit.operation(
        buildSendFile({
          deliver: kit.uses.messages.deliver,
          threadID: options.threadID,
          files: kit.uses.files,
        }),
      ),
      'code.read-sent': kit.operation(buildReadSent()),
      'code.forget': kit.operation(buildForgetRun()),
    },
    projections: [kit.projection(codeProjection)],
  });
}
