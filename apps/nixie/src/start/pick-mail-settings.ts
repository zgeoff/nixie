import { toExactOptional } from '@zgeoff/std';
import type { NixieEnvSettings } from '../types.ts';

export interface NixieMailSettings {
  // How often nixie asks the mail service for new mail. Left out, it is 30 seconds.
  readonly hostPollIntervalMs?: number;

  // Where a mail service names its other addresses. Left out, it is Fastmail's own.
  readonly sessionURL?: string;
}

type MailSetting = Extract<keyof NixieEnvSettings, `NIXIE_MAIL_${string}`>;

// What the mailbox runs with. Each setting left out is left out here too, and keeps its usual value.
export function pickMailSettings(
  settings: Partial<Pick<NixieEnvSettings, MailSetting>>,
): NixieMailSettings {
  return toExactOptional({
    hostPollIntervalMs: settings.NIXIE_MAIL_HOST_POLL_INTERVAL,
    sessionURL: settings.NIXIE_MAIL_SESSION_URL,
  });
}
