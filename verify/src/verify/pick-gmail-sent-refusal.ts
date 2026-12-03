import type { z } from 'zod';
import type { controlRoutes } from './harness/control-routes';

type SentMail = z.output<typeof controlRoutes.gmailSent.output>['sent'][number];

interface ExpectedSent {
  readonly count: number;

  // the To header that the one mail carries; checked only when exactly one mail is expected
  readonly to?: string | undefined;

  // the Subject and the plain text that the one mail carries, and whether it holds an HTML part
  readonly subject?: string | undefined;
  readonly text?: string | undefined;
  readonly hasHTML?: boolean | undefined;
}

// A send that went out twice, or not at all, or to the wrong address, shows in the mailbox that the
// fake Gmail kept, which no record of nixie's own can show.
export function pickGmailSentRefusal(
  sent: readonly SentMail[],
  expected: ExpectedSent,
): string | null {
  if (sent.length !== expected.count) {
    return `the fake Gmail took ${sent.length} sent mails, not ${expected.count}`;
  }

  const [only] = sent;

  if (expected.to !== undefined && only?.to.toLowerCase() !== expected.to.toLowerCase()) {
    return `the sent mail went to ${only?.to ?? 'no one'}, not ${expected.to}`;
  }

  if (expected.subject !== undefined && only?.subject !== expected.subject) {
    return `the sent mail has the subject ${only?.subject ?? ''}, not ${expected.subject}`;
  }

  if (expected.text !== undefined && only?.text !== expected.text) {
    return `the sent mail has the text ${only?.text ?? ''}, not ${expected.text}`;
  }

  if (expected.hasHTML !== undefined && only?.hasHTML !== expected.hasHTML) {
    return `the sent mail ${only?.hasHTML === true ? 'has' : 'has no'} HTML part, not the other way`;
  }

  return null;
}
