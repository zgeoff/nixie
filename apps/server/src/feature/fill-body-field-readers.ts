import type { BodyFieldReader } from '@heynixie/api';
import { bodyFieldReaders } from '@heynixie/api';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { readMailBodyFields } from '@heynixie/mail';
import type { BodyFieldsRequest } from '@heynixie/policy/action';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailFileReader } from '../mail/build-mail-file-reader';

interface BodyFieldReadersConfig {
  readonly google?: unknown;
  readonly devices?: unknown;
  readonly code?: unknown;
  readonly mail?: unknown;

  // the reply rule that a mail send shows when it sets none
  readonly wake_rules?: { readonly reply_expiry: number };
}

// Fills the list of readers that add fields to an action's card with the readers of the features
// that are on, and empties it when none is. It runs before any part starts.
export function fillBodyFieldReaders(config: BodyFieldReadersConfig): void {
  const readers: readonly BodyFieldReader[] = [
    ...(config.google === undefined
      ? []
      : [
          (...args: Parameters<BodyFieldReader>) =>
            readGoogleBodyFields(buildGoogleToolkit(), ...args),
        ]),
    ...(config.devices === undefined ? [] : [readPackageBodyFields]),
    ...(config.code === undefined
      ? []
      : [
          (_log: unknown, request: BodyFieldsRequest) =>
            Promise.resolve(buildCodeRunBodyFields(request)),
        ]),
    ...(config.mail === undefined || config.wake_rules === undefined
      ? []
      : [buildMailBodyFieldReader(config.wake_rules.reply_expiry)]),
  ];

  bodyFieldReaders.set(readers);
}

function buildMailBodyFieldReader(replyExpiryMs: number): BodyFieldReader {
  return (log, request) => readMailBodyFields(buildMailFileReader(log), request, replyExpiryMs);
}
