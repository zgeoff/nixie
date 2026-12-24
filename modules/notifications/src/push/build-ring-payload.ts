import type { PushPayload } from '../types.ts';

export function buildRingPayload(link: string, origin: string): PushPayload {
  return { text: 'nixie is calling', link: new URL(link, origin).href, isLoud: true };
}
