import type { BodyFieldReader } from '@heynixie/api';
import { readMailBodyFields } from '@heynixie/mail';
import { buildMailFileReader } from './build-mail-file-reader';

export interface MailBodyFieldsConfig {
  readonly mail?: unknown;
  readonly wake_rules?: { readonly reply_expiry: number };
}

export function buildMailBodyFieldReaders(
  config: MailBodyFieldsConfig,
): readonly BodyFieldReader[] {
  const replyExpiryMs = config.wake_rules?.reply_expiry;

  if (config.mail === undefined || replyExpiryMs === undefined) {
    return [];
  }

  return [(log, request) => readMailBodyFields(buildMailFileReader(log), request, replyExpiryMs)];
}
