import { SendRefusedError } from '@heynixie/kernel';
import { DOCS_ORIGIN, SHEETS_ORIGIN } from '../constants.ts';
import type { RefusedReply } from './make-ask-google.ts';

export function toRefusedError(reply: RefusedReply, origin?: string): SendRefusedError {
  if (
    (origin === DOCS_ORIGIN || origin === SHEETS_ORIGIN) &&
    reply.status === 403 &&
    reply.reasons.some(
      (reason) => reason === 'SERVICE_DISABLED' || reason === 'accessNotConfigured',
    )
  ) {
    const api = origin === DOCS_ORIGIN ? 'Docs' : 'Sheets';
    const libraryURL = `https://console.cloud.google.com/apis/library/${new URL(origin).hostname}`;

    return new SendRefusedError(
      `The Google ${api} API is off for the Google Cloud project used by nixie. Turn it on at ${libraryURL}.`,
      { changed: reply.changed },
    );
  }

  const codes = [String(reply.status), ...reply.reasons.slice(0, 3)].join(', ');

  return new SendRefusedError(`Google refused it (${codes}).`, { changed: reply.changed });
}
