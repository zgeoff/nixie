import { SendRefusedError } from '@heynixie/kernel';
import { describeAccountRefusal } from '../accounts/describe-account-refusal.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { GoogleAnswerError } from '../wire/google-answer-error.ts';
import { pickEarlierChange } from '../wire/pick-earlier-change.ts';
import { SignInEndedError } from '../wire/sign-in-ended-error.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';

// What an attempt throws for a change that failed, in words that whoever asked reads. An error that says
// nothing of what Google did stays as it is, and nixie looks.
export function toChangeError(error: unknown, accountID: string, ownerName: string): unknown {
  if (error instanceof SignInEndedError) {
    return new SendRefusedError(
      describeAccountRefusal(
        { kind: 'sign-in-again', accountID: accountIDSchema.parse(accountID) },
        ownerName,
      ),
      pickEarlierChange(error.mayHaveChanged),
    );
  }

  return error instanceof GoogleAnswerError ? toRefusedError(error.reply) : error;
}
