import { match } from 'ts-pattern';
import type { Preview } from './types';

// Why a preview that was just opened serves nothing yet, and what to do about it, or null when it
// serves at its URL.
export function pickPreviewRefusal(
  preview: Pick<Preview, 'status' | 'url' | 'failure'>,
): { reason: string; hint: string } | null {
  const building = {
    reason: `is not ready: it is ${preview.status}`,
    hint: 'A build takes minutes; run `bun verify attach` again until it passes.',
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
