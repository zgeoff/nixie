import type { FakeGoogleSite } from '@heynixie/server/test-utils';
import { collectGuestAddresses } from './collect-guest-addresses';
import { hasSentHTML } from './has-sent-html';
import { parseSentSubject } from './parse-sent-subject';
import { readSentText } from './read-sent-text';
import type { ControlHandlers } from './serve-control';

type GoogleReadHandlers = Pick<
  ControlHandlers,
  'readCalendarWrites' | 'readDriveFiles' | 'readGmailSent'
>;

// The control handlers that read what nixie wrote to the fake Google account.
export function buildGoogleReadHandlers(google: FakeGoogleSite): GoogleReadHandlers {
  return {
    readCalendarWrites: () => ({
      writes: google.calendar.writes.map((write) => {
        const event = google.calendar.events.get(write.calendar)?.get(write.id);

        return {
          method: write.method,
          sendUpdates: write.sendUpdates,
          title: typeof event?.['summary'] === 'string' ? event['summary'] : '',
          guests: collectGuestAddresses(event?.['attendees']),
        };
      }),
    }),
    readDriveFiles: () => ({
      files: [...google.drive.files.values()].map((file) => ({
        name: file.name,
        mimeType: file.mimeType,
        text: new TextDecoder().decode(file.bytes),
      })),
    }),
    readGmailSent: () => ({
      sent: google.gmail.sent.map((mail) => ({
        to: mail.headers.find(([name]) => name.toLowerCase() === 'to')?.[1] ?? '',
        messageID: mail.headers.find(([name]) => name.toLowerCase() === 'message-id')?.[1] ?? '',
        subject: parseSentSubject(
          mail.headers.find(([name]) => name.toLowerCase() === 'subject')?.[1] ?? '',
        ),
        text: readSentText(mail.root),
        hasHTML: hasSentHTML(mail.root),
      })),
    }),
  };
}
