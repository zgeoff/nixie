import type { ComputerReply, FillReport } from '@heynixie/wire/computer';

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

export function refuseFill(
  reason: Extract<ComputerReply, { kind: 'fill-refused' }>['reason'],
  origin: string | null,
  report: FillReport | null,
  hasFilled: boolean,
): FillReply {
  return { kind: 'fill-refused', ok: false, reason, origin, hasFilled, report };
}
