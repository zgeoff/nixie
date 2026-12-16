import type { ComputerReply, FillReport, FillStage } from '@heynixie/wire/computer';

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

export interface FillStop {
  readonly hasFilled: boolean;
  readonly stoppedAt: FillStage;
}

// the stop of a fill that refused in its checks, before any value reached a field
export const stoppedInChecks: FillStop = { hasFilled: false, stoppedAt: 'checks' };

export function refuseFill(
  reason: Extract<ComputerReply, { kind: 'fill-refused' }>['reason'],
  origin: string | null,
  report: FillReport | null,
  stop: FillStop,
): FillReply {
  return { kind: 'fill-refused', ok: false, reason, origin, report, ...stop };
}
