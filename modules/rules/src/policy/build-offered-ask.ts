import type { Ruling } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { CardOffer } from './types.ts';

type Asked = Extract<Ruling, { kind: 'ask' }>;

// The question with what else its card can do beside what it already shows.
export function buildOfferedAsk(asked: Asked, offers: readonly CardOffer[]): Asked {
  if (offers.length === 0) {
    return asked;
  }

  const shown = isRecord(asked.reason.detail) ? asked.reason.detail : {};

  return { ...asked, reason: { ...asked.reason, detail: z.json().parse({ ...shown, offers }) } };
}
