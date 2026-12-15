import { mailWakeSource, readMailBodyFields } from '@heynixie/mail';
import type { FeatureProvider } from '../feature/types';
import { buildMailFileReader } from './build-mail-file-reader';

export const mailProvider: FeatureProvider = {
  mailSource: mailWakeSource,
  buildBodyFieldReader: (replyExpiryMs) => (log, request) =>
    readMailBodyFields(buildMailFileReader(log), request, replyExpiryMs),
};
