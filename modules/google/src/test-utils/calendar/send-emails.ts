import type { StandInRequest } from '../types.ts';
import type { CalendarState, SentEmail } from './types.ts';

// Sends the mails about a change, as sendUpdates asks. With no sendUpdates, only guests who don't use
// Google Calendar hear, which here are those outside gmail.com.
export function sendEmails(
  state: Pick<CalendarState, 'emails'>,
  request: Pick<StandInRequest, 'account' | 'query'>,
  mail: Pick<SentEmail, 'about' | 'eventID'> & { readonly to: readonly string[] },
): void {
  const mode = request.query.get('sendUpdates') ?? 'externalOnly';

  const others = new Set(mail.to.filter((address) => address !== request.account));

  for (const to of others) {
    if (mode === 'all' || (mode === 'externalOnly' && !to.endsWith('@gmail.com'))) {
      state.emails.push({ to, eventID: mail.eventID, about: mail.about });
    }
  }
}
