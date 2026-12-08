import type { z } from 'zod';
import type { controlRoutes } from './harness/control-routes';

type SentMail = z.output<typeof controlRoutes.gmailSent.output>['sent'][number];

interface ExpectedSent {
  // every mail sent since the test build started; checked only when given, because an earlier check
  // on the same test build leaves its mails
  readonly count?: number | undefined;

  // the To header that the last mail carries
  readonly to?: string | undefined;

  // the Subject and the plain text that the last mail carries, and whether it holds an HTML part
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
  if (expected.count !== undefined && sent.length !== expected.count) {
    return `the fake Gmail took ${sent.length} sent mails, not ${expected.count}`;
  }

  const last = sent.at(-1);

  const expectsMail = [expected.to, expected.subject, expected.text, expected.hasHTML].some(
    (field) => field !== undefined,
  );

  if (last === undefined) {
    return expectsMail ? 'the fake Gmail sent no mail' : null;
  }

  if (expected.to !== undefined && last.to.toLowerCase() !== expected.to.toLowerCase()) {
    return `the sent mail went to ${last.to}, not ${expected.to}`;
  }

  if (expected.subject !== undefined && last.subject !== expected.subject) {
    return `the sent mail has the subject ${last.subject}, not ${expected.subject}`;
  }

  if (expected.text !== undefined && last.text !== expected.text) {
    return `the sent mail has the text ${last.text}, not ${expected.text}`;
  }

  if (expected.hasHTML !== undefined && last.hasHTML !== expected.hasHTML) {
    return `the sent mail ${last.hasHTML ? 'has' : 'has no'} HTML part, not the other way`;
  }

  return null;
}
