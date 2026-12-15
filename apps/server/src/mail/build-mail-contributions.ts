import { mailWakeSource, readMailBodyFields } from '@heynixie/mail';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { bodyFieldReader } from '../server/body-field-reader';
import { mailSource } from '../triggers/mail-source';
import { buildMailFileReader } from './build-mail-file-reader';

export function buildMailContributions(config: Pick<DeploymentConfig, 'wake_rules'>) {
  const replyExpiryMs = config.wake_rules.reply_expiry;

  return [
    mailSource.provide(mailWakeSource),
    bodyFieldReader.provide((log, request) =>
      readMailBodyFields(buildMailFileReader(log), request, replyExpiryMs),
    ),
  ];
}
