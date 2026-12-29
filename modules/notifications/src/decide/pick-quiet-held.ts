import type { NoticeRow } from '../types.ts';

interface AskedPushFacts {
  readonly kind: NoticeRow['kind'];
  readonly is_urgent: number;
}

interface QuietHeld<Push> {
  // The pushes to act now.
  readonly due: readonly Push[];

  // When the quiet hours that hold the rest end, or null when they hold none.
  readonly untilMs: number | null;
}

// Keeps a message that isn't urgent until quiet hours end. A count and a ring have rules of their own.
export function pickQuietHeld<Push extends AskedPushFacts>(
  asked: readonly Push[],
  quietEndMs: number | null,
): QuietHeld<Push> {
  const due = asked.filter(
    (push) => quietEndMs === null || push.kind !== 'message' || push.is_urgent === 1,
  );

  return { due, untilMs: due.length === asked.length ? null : quietEndMs };
}
