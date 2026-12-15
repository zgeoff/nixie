import type { BodyFieldReader } from '@heynixie/api';
import { buildCodeRunBodyFields } from '@heynixie/connectors/code';
import { readPackageBodyFields } from '@heynixie/devices';
import { readGoogleBodyFields } from '@heynixie/google';
import { readMailBodyFields } from '@heynixie/mail';
import type { BodyFieldsRequest } from '@heynixie/policy/action';
import { readVaultBodyFields } from '@heynixie/vault';
import { readWalletBodyFields } from '@heynixie/wallet';
import { buildGoogleToolkit } from '../google/build-google-toolkit';
import { buildMailFileReader } from '../mail/build-mail-file-reader';

interface BodyFieldReadersConfig {
  readonly google?: unknown;
  readonly devices?: unknown;
  readonly mail?: unknown;
  readonly vault?: unknown;
  readonly wallet?: unknown;

  // the reply rule that a mail send shows when it sets none
  readonly wake_rules?: { readonly reply_expiry: number };
}

export function buildBodyFieldReaders(config: BodyFieldReadersConfig): readonly BodyFieldReader[] {
  return [
    ...(config.google === undefined
      ? []
      : [
          (...args: Parameters<BodyFieldReader>) =>
            readGoogleBodyFields(buildGoogleToolkit(), ...args),
        ]),
    ...(config.devices === undefined ? [] : [readPackageBodyFields]),
    (_log: unknown, request: BodyFieldsRequest) => Promise.resolve(buildCodeRunBodyFields(request)),
    ...(config.vault === undefined ? [] : [readVaultBodyFields]),
    ...(config.wallet === undefined ? [] : [readWalletBodyFields]),
    ...(config.mail === undefined || config.wake_rules === undefined
      ? []
      : [buildMailBodyFieldReader(config.wake_rules.reply_expiry)]),
  ];
}

function buildMailBodyFieldReader(replyExpiryMs: number): BodyFieldReader {
  return (log, request) => readMailBodyFields(buildMailFileReader(log), request, replyExpiryMs);
}
