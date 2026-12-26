import { match } from 'ts-pattern';
import type { FinishedSignIn } from './types.ts';

type SignInRefusal = Extract<FinishedSignIn, { kind: 'refused' }>['reason'];

// Why nixie finished no sign-in, and what you can do next.
export function describeSignInRefusal(reason: SignInRefusal): string {
  return match(reason)
    .with(
      'not-found',
      () =>
        'No sign-in waits for this page. It may have finished already, or a newer one replaced it.',
    )
    .with(
      'other-session',
      () =>
        'You started this sign-in in another browser. Finish it there, or start it again in this one.',
    )
    .with('try-again', () => 'nixie could not reach the service, and the sign-in still waits.')
    .with(
      'refused-by-you',
      () => 'The service says that you did not agree, so nixie is not signed in.',
    )
    .with('expired', () => 'The sign-in took longer than 10 minutes. Start it again.')
    .with(
      'wrong-issuer',
      () =>
        'nixie could not tell that the answer came from the service you signed in to, so it kept nothing.',
    )
    .with(
      'other-account',
      () =>
        'You signed in with another account than the one that nixie has. Start again, and pick the same account.',
    )
    .with(
      'nothing-lasting',
      () => 'The service gave nixie no lasting sign-in, so nixie kept nothing. Start it again.',
    )
    .with(
      'removal-under-way',
      () =>
        'nixie is still telling the service that an earlier sign-in to this account ended. Start again in a minute.',
    )
    .with('provider-refused', () => 'The service refused the sign-in. Start it again.')
    .with(
      'provider-unreachable',
      () => 'The service did not finish the sign-in, and nixie kept nothing. Start it again.',
    )
    .with(
      'not-kept',
      () =>
        'nixie did not keep the sign-in. This browser may have locked before it was done. Start it again.',
    )
    .exhaustive();
}
