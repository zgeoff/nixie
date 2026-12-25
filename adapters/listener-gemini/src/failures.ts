import { SendRefusedError } from '@heynixie/kernel';

// What the assistant hears when no answer came. mayHaveChanged keeps the charge of a question that
// Gemini may have billed. canClear has nixie try again, because Gemini billed nothing and the failure
// may pass.
export const failures = {
  questionTooLong: () =>
    new SendRefusedError('the question is too long for the listener, so shorten it'),
  keyRefused: (reason: string) => new SendRefusedError(reason),
  notReached: () => new SendRefusedError('Gemini could not be reached', { canClear: true }),
  answeredError: (reason: string) => new SendRefusedError(reason, { canClear: true }),
  notTaken: () => new SendRefusedError('Gemini did not take the audio file', { canClear: true }),
  notProcessed: () =>
    new SendRefusedError('Gemini could not process the audio file', { canClear: true }),
  noAnswer: () =>
    new SendRefusedError('Gemini listened and gave no answer', { mayHaveChanged: true }),
  unreadable: () =>
    new SendRefusedError('Gemini answered with a reply nixie cannot read', {
      mayHaveChanged: true,
    }),
  brokeOff: () =>
    new SendRefusedError('Gemini broke off, so no answer came', { mayHaveChanged: true }),
  tookTooLong: () =>
    new SendRefusedError('the listener took too long to answer', { mayHaveChanged: true }),
} as const;
