import { dirname, join } from 'node:path';
import type { DriveContext } from '@wringer/core';
import invariant from 'tiny-invariant';
import { runHostCLI } from './run-host-cli.ts';

// Backs up the running nixie with `nixie backup`, into a new folder beside its store, which the stop
// of the test build removes. Returns the folder.
export async function writeHostBackup(
  ctx: Pick<DriveContext, 'endpoints' | 'exec'>,
): Promise<string> {
  const dataPath = ctx.endpoints['db'];

  invariant(dataPath !== undefined, "the local harness's ready line names no db");

  const folder = join(dirname(dataPath), `backup-${crypto.randomUUID()}`);

  await runHostCLI(ctx, ['backup', '--to', folder]);

  return folder;
}
