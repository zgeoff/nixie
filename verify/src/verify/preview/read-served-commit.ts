import { WringerError } from '@wringer/core';
import type { Preview } from './types';

// The commit that the preview's newest successful deploy ran. With none, the preview has not
// finished its first build, so the agent waits for it. A plain error here would reach the agent as
// `internal`, which says the CLI has a bug.
export async function readServedCommit(
  readPreview: () => Promise<Pick<Preview, 'deployedCommit'>>,
): Promise<string> {
  const preview = await readPreview();

  if (preview.deployedCommit === null) {
    throw new WringerError('environment', {
      message: 'the preview has no successful deploy yet',
      hint: 'Run `bun verify attach` again until the preview is ready.',
    });
  }

  return preview.deployedCommit;
}
