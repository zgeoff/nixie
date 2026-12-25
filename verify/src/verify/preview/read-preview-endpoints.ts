import { WringerError } from '@wringer/core';
import type { Endpoints } from '@wringer/core';
import invariant from 'tiny-invariant';
import { pickPreviewRefusal } from './pick-preview-refusal';
import { previewSchema } from './preview-schema';
import { redactAddresses } from './redact-addresses';
import { runPreviewService } from './run-preview-service';
import type { Preview } from './types';

type Env = Readonly<Record<string, string | undefined>>;

// The preview's own origin. Opening the preview deploys its head commit, or wakes it, and it has
// an origin to serve from once it is ready.
export async function readPreviewEndpoints(
  env: Env,
  readPreview: () => Promise<Preview>,
): Promise<Endpoints> {
  const listed = await readPreview();

  const answer = await runPreviewService(
    env,
    ['open', listed.previewID],
    AbortSignal.timeout(120_000),
  );

  const opened = previewSchema.parse(answer);
  const refusal = pickPreviewRefusal(opened, listed.failure);

  if (refusal !== null) {
    throw new WringerError('environment', {
      message: `The preview ${redactAddresses(refusal.reason, env['STICKYBEAK_URL'] ?? '')}.`,
      hint: refusal.hint,
    });
  }

  invariant(opened.url !== null);

  return { web: new URL(opened.url).origin };
}
