import { SendRefusedError } from '@heynixie/kernel';
import { describeAccountRefusal } from '../../accounts/describe-account-refusal.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';

// What an attempt throws for a change that failed. A plain no of Gmail's says that nothing changed. An
// error of its servers says nothing, so it stays as it is, and nixie looks.
export function toChangeError(error: unknown, accountID: string, ownerName: string): unknown {
  if (!(error instanceof GoogleAnswerError) || error.answer.kind === 'server-error') {
    return error;
  }

  const signInAgain = describeAccountRefusal(
    { kind: 'sign-in-again', accountID: accountIDSchema.parse(accountID) },
    ownerName,
  );

  const reason =
    error.answer.kind === 'unauthorised' ? signInAgain : `Gmail refused it: ${error.message}.`;

  return new SendRefusedError(reason);
}
