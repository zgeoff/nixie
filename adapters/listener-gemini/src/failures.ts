import { SendRefusedError } from '@heynixie/kernel';

// Each says in nixie's own words what went wrong, because the text of the service could quote the
// recording. mayHaveChanged keeps the charge of a question that Gemini may have billed.
export const failures = {
  keyRefused: () =>
    new SendRefusedError(
      'Gemini refused the key, so it has to be replaced on the Recordings page before you ask again',
    ),
  questionTooLong: () =>
    new SendRefusedError('the question is too long for the listener, so shorten it'),
  notTaken: () => new SendRefusedError("the listener couldn't take the recording"),
  noAnswer: () =>
    new SendRefusedError('the listener heard the recording and gave no answer', {
      mayHaveChanged: true,
    }),
  brokeOff: () =>
    new SendRefusedError('the listener broke off, so no answer came', { mayHaveChanged: true }),
  tookTooLong: () =>
    new SendRefusedError('the listener took too long to answer', { mayHaveChanged: true }),
} as const;
