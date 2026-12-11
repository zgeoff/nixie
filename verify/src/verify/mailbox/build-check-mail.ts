export interface CheckMail {
  readonly raw: string;

  // the Message-ID without its angle brackets, which finds the mail in Sent and in the inbox
  readonly messageID: string;
  readonly subject: string;
}

// The mail a round trip sends from the mailbox to itself. Its subject marks it as a verify check, so
// it reads as one in the inbox.
export function buildCheckMail(address: string, checkID: string, sentAtMs: number): CheckMail {
  const domain = address.slice(address.lastIndexOf('@') + 1);
  const messageID = `verify-check-${checkID}@${domain}`;
  const subject = `[nixie verify check] mailbox round trip ${checkID}`;

  const raw = [
    `Message-ID: <${messageID}>`,
    `Date: ${new Date(sentAtMs).toUTCString()}`,
    `From: ${address}`,
    `To: ${address}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'This mail is a check that nixie can send from its mailbox and read it back. It needs no answer.',
    '',
  ].join('\r\n');

  return { raw, messageID, subject };
}
