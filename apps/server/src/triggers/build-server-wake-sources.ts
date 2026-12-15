import { mailWakeSource } from '@heynixie/mail';
import { phoneTextSource } from '@heynixie/phone';
import { buildWakeSources } from '@heynixie/triggers/wake';
import type { WakeSources } from '@heynixie/triggers/wake';

interface Config {
  readonly mail?: unknown;
  readonly phone?: unknown;
}

export function buildServerWakeSources(config: Config): WakeSources {
  const mail = config.mail === undefined ? [] : [mailWakeSource];
  const texts = config.phone === undefined ? [] : [phoneTextSource];

  return buildWakeSources(mail, texts);
}
