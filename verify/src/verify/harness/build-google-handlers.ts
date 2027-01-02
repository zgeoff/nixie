import type { StandInGoogle } from '@heynixie/google/test-utils/stand-in-google';
import { parseMail } from '@heynixie/mail-text';
import { standInAccounts } from './constants.ts';
import type { ControlHandlers } from './serve-control.ts';
import type { GoogleAPI } from './start-google-api.ts';

type GoogleHandlers = Pick<
  ControlHandlers,
  'calendarWritten' | 'deliverGmail' | 'driveFiles' | 'endGoogleSignIn' | 'gmailSent'
>;

// Puts mail in the accounts of the stand-in for Google, and reads what nixie wrote there. api is null
// where nixie reaches the real Google.
export function buildGoogleHandlers(api: Pick<GoogleAPI, 'google'> | null): GoogleHandlers {
  const getGoogle = (): StandInGoogle => {
    if (api === null) {
      throw new Error('this target reaches the real Google');
    }

    return api.google;
  };

  return {
    deliverGmail: (mail) => {
      const google = getGoogle();
      const account = standInAccounts.find((one) => one.address === mail.account);

      if (account === undefined) {
        const known = standInAccounts.map((one) => one.address).join(', ');

        throw new Error(`the stand-in for Google has no account ${mail.account}, only ${known}`);
      }

      google.gmail.open(account.address).deliver({
        from: mail.from,
        to: [account.address],
        subject: mail.subject,
        text: mail.text,
      });

      return { account: account.address };
    },
    endGoogleSignIn: (asked) => {
      const google = getGoogle();
      const account = standInAccounts.find((one) => one.address === asked.account);

      if (account === undefined) {
        const known = standInAccounts.map((one) => one.address).join(', ');

        throw new Error(`the stand-in for Google has no account ${asked.account}, only ${known}`);
      }

      google.endGrants(account.address);

      return { account: account.address };
    },
    gmailSent: () => {
      const google = getGoogle();

      return {
        sent: standInAccounts.flatMap((account) =>
          google.gmail
            .open(account.address)
            .listSent()
            .map((sent) => {
              const mail = parseMail(sent.raw);

              return {
                account: account.address,
                to: [...mail.to, ...mail.cc],
                subject: mail.subject,
                text: mail.text,
                hasHTML: mail.html !== '',
                isReply: mail.references.length > 0,
              };
            }),
        ),
      };
    },
    calendarWritten: () => {
      const google = getGoogle();

      return {
        events: standInAccounts.flatMap((account) =>
          google.calendar.listEvents(account.address).map((event) => ({
            account: account.address,
            title: event.summary ?? '',
            start: toTimeText(event.start),
            end: toTimeText(event.end),
            status: event.status,
            guests: event.attendees.map((guest) => guest.email),
            emails: google.calendar.emails
              .filter((email) => email.eventID === event.id)
              .map((email) => ({ to: email.to, about: email.about })),
          })),
        ),
      };
    },
    driveFiles: () => {
      const google = getGoogle();

      return {
        files: standInAccounts.flatMap((account) =>
          google.drive.listFiles(account.address).map((file) => {
            const sharing = file.isShared || file.driveID !== null ? { isShared: true } : {};
            const cells = file.sheets === undefined ? {} : { sheets: file.sheets };

            const saved = {
              account: account.address,
              name: file.name,
              mimeType: file.mimeType,
              text: google.drive.readText(account.address, file.id),
              isInTrash: file.isTrashed,
            };

            return Object.assign(saved, sharing, cells);
          }),
        ),
      };
    },
  };
}

type EventTime = ReturnType<StandInGoogle['calendar']['getEvent']>['start'];

// A time, or a date alone for an event that takes the whole day.
function toTimeText(time: EventTime): string {
  return 'date' in time ? time.date : time.dateTime;
}
