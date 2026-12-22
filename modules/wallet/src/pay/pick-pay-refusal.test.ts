import { expect, test } from 'bun:test';
import { pickPayRefusal } from './pick-pay-refusal';

test.each([
  { reason: 'origin_mismatch', code: 'ORIGIN_MISMATCH' },
  { reason: 'page_changed', code: 'PAGE_CHANGED' },
  { reason: 'no_field', code: 'NO_CARD_FIELD' },
  { reason: 'cross_origin_submit', code: 'CROSS_ORIGIN_SUBMIT' },
  { reason: 'tab_gone', code: 'TAB_GONE' },
  { reason: 'stale_element', code: 'STALE_ELEMENT' },
  { reason: 'total_changed', code: 'TOTAL_CHANGED' },
  { reason: 'failed', code: 'FAILED' },
] as const)('#pickPayRefusal names $code for the refusal $reason', (row) => {
  const refusal = pickPayRefusal(
    {
      kind: 'fill-refused',
      ok: false,
      reason: row.reason,
      origin: null,
      hasFilled: false,
      stoppedAt: 'checks',
      report: null,
    },
    't1',
  );

  expect(refusal.refusalCode).toBe(row.code);
});

test('#pickPayRefusal says the card fields are cleared when the fill typed before it stopped', () => {
  const refusal = pickPayRefusal(
    {
      kind: 'fill-refused',
      ok: false,
      reason: 'total_changed',
      origin: 'https://shop.example.org',
      hasFilled: true,
      stoppedAt: 'typing',
      report: null,
    },
    't1',
  );

  expect(JSON.stringify(refusal.result)).toContain('card fields are cleared');
});
