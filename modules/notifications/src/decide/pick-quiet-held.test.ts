import { expect, test } from 'bun:test';
import { pickQuietHeld } from './pick-quiet-held.ts';

test.each([
  { kind: 'message' as const, urgent: 0, quietEndMs: 500, due: 0, untilMs: 500 },
  { kind: 'message' as const, urgent: 1, quietEndMs: 500, due: 1, untilMs: null },
  { kind: 'message' as const, urgent: 0, quietEndMs: null, due: 1, untilMs: null },
  { kind: 'count' as const, urgent: 0, quietEndMs: 500, due: 1, untilMs: null },
  { kind: 'ring' as const, urgent: 1, quietEndMs: 500, due: 1, untilMs: null },
])(
  'it keeps $due of a $kind push with urgent $urgent when quiet hours end at $quietEndMs',
  (row) => {
    const held = pickQuietHeld([{ kind: row.kind, is_urgent: row.urgent }], row.quietEndMs);

    expect({ due: held.due.length, untilMs: held.untilMs }).toStrictEqual({
      due: row.due,
      untilMs: row.untilMs,
    });
  },
);
