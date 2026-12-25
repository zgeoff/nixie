import { match } from 'ts-pattern';
import type { Preview } from './types';

// Why a preview that was just opened serves nothing yet, and what to do about it, or null when it
// serves at its URL. Opening a preview retries what failed and clears its record of it, so the
// failure from before the call is the one way to hear why.
export function pickPreviewRefusal(
  preview: Pick<Preview, 'status' | 'url' | 'failure'>,
  earlierFailure: Preview['failure'],
): { reason: string; hint: string } | null {
  const building =
    earlierFailure === null
      ? {
          reason: `is not ready: it is ${preview.status}`,
          hint: 'A build takes minutes; run `bun verify attach` again until it passes.',
        }
      : {
          reason: `is not ready: it is ${preview.status}, and the try before failed: ${earlierFailure.message}`,
          hint: 'This call started another try. When your commit caused the failure, push a fix; otherwise run `bun verify attach` again until it passes.',
        };

  return match(preview.status)
    .with('ready', () => (preview.url === null ? building : null))
    .with('waiting', 'queued', 'building', 'asleep', () => building)
    .with('failed', () =>
      preview.failure?.step === 'wake'
        ? {
            reason: `did not wake: ${preview.failure.message}`,
            hint: 'Run `bun verify attach` again in a few minutes, which wakes it again.',
          }
        : {
            reason: `failed to deploy: ${preview.failure?.message ?? 'the service gave no reason'}`,
            hint: 'Push a fix. When the fault was not in your commit, run `bun verify attach` again, which retries the deploy.',
          },
    )
    .with('ended', () => ({
      reason: 'has ended',
      hint: 'Nothing serves it any more; run `bun verify use --target local` to check the change there.',
    }))
    .exhaustive();
}
