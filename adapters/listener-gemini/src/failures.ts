import { SendRefusedError } from '@heynixie/kernel';

// What the assistant hears when no answer came. changed is 'unknown' for a question that Gemini may
// have billed, which keeps its charge. canClear has nixie try again, because the failure may pass.
export const failures = {
  questionTooLong: () =>
    new SendRefusedError('the question is too long for the listener, so shorten it', {
      changed: 'nothing',
    }),
  keyRefused: (reason: string) => new SendRefusedError(reason, { changed: 'nothing' }),
  notReached: (canClear: boolean) =>
    new SendRefusedError('Gemini could not be reached', { changed: 'nothing', canClear }),
  answeredError: (reason: string) =>
    new SendRefusedError(reason, { changed: 'nothing', canClear: true }),
  notTaken: () =>
    new SendRefusedError('Gemini did not take the audio file', {
      changed: 'nothing',
      canClear: true,
    }),
  notProcessed: () =>
    new SendRefusedError('Gemini could not process the audio file', {
      changed: 'nothing',
      canClear: true,
    }),
  noAnswer: () =>
    new SendRefusedError('Gemini listened and gave no answer', { changed: 'unknown' }),
  unreadable: () =>
    new SendRefusedError('Gemini answered with a reply nixie cannot read', { changed: 'unknown' }),
  brokeOff: () =>
    new SendRefusedError('Gemini broke off, so no answer came', { changed: 'unknown' }),
  tookTooLong: () =>
    new SendRefusedError('the listener took too long to answer', { changed: 'unknown' }),
} as const;
