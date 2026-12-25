import { WringerError } from '@wringer/core';
import type { Host } from '@wringer/core';
import { z } from 'zod';
import { runPreviewService } from './run-preview-service';
import type { Preview } from './types';

const ranSchema = z.object({
  exitCode: z.int(),
  stdout: z.string(),
  stderr: z.string(),
  isTruncated: z.boolean(),
});

type Env = Readonly<Record<string, string | undefined>>;

// Each command runs in the preview's nixie container, through the preview service. The service's
// address and the token come from the environment, so no deployment's names live in the repo. A
// preview is on another machine, so it takes the kind of a remote host.
export function createPreviewHost(env: Env, readPreview: () => Promise<Preview>): Host {
  return {
    kind: 'ssh',
    run: async (request) => {
      if (request.stdin !== undefined) {
        throw new WringerError('environment', {
          message: 'the preview service takes no input for a command',
        });
      }

      const preview = await readPreview();

      // the whole input goes as JSON, so no flag of the command is read as one of the CLI's
      const input = JSON.stringify({
        previewID: preview.previewID,
        service: 'nixie',
        argv: request.argv,
      });

      const answer = await runPreviewService(env, ['run', '--input', input], request.signal);

      const { isTruncated, ...ran } = ranSchema.parse(answer);

      if (isTruncated) {
        throw new WringerError('environment', {
          message: 'the preview service cut the output of the command',
          hint: 'Run a command that prints less.',
        });
      }

      return ran;
    },

    // the preview target declares no stream driver, so nothing follows a command there
    follow: () =>
      Promise.reject(
        new WringerError('environment', {
          message: 'the preview service follows no command',
        }),
      ),
  };
}
