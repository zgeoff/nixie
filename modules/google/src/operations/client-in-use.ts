import { match } from 'ts-pattern';
import { z } from 'zod';

export const clientInUse = z.object({
  kind: z.literal('client-in-use'),
  by: z.enum(['account', 'sign-in', 'removal']),
});

// Why the client has to stay for now, and what ends that.
export function describeClientInUse(refusal: z.infer<typeof clientInUse>): string {
  return match(refusal.by)
    .with('account', () => 'A Google account uses this client. Forget every account first.')
    .with(
      'sign-in',
      () => 'A sign-in with this client is open. Finish it, or wait 10 minutes until it ends.',
    )
    .with(
      'removal',
      () => 'nixie is telling Google that you forgot an account. Try again once Google answered.',
    )
    .exhaustive();
}
