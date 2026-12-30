import { expect, test } from 'bun:test';
import { toRefusedError } from './to-refused-error.ts';

test.each([
  {
    api: 'Docs',
    hostname: 'docs.googleapis.com',
    reason: 'SERVICE_DISABLED',
    changed: 'nothing',
  },
  {
    api: 'Sheets',
    hostname: 'sheets.googleapis.com',
    reason: 'accessNotConfigured',
    changed: 'unknown',
  },
] as const)('it links to the Google Cloud setup for the disabled $api API', (row) => {
  const error = toRefusedError(
    { kind: 'refused', status: 403, reasons: [row.reason], changed: row.changed },
    `https://${row.hostname}`,
  );

  expect(error).toMatchObject({
    message: `The Google ${row.api} API is off for the Google Cloud project used by nixie. Turn it on at https://console.cloud.google.com/apis/library/${row.hostname}.`,
    changed: row.changed,
  });
});

test.each([
  { origin: undefined, reason: 'SERVICE_DISABLED' },
  { origin: 'https://www.googleapis.com', reason: 'accessNotConfigured' },
  { origin: 'https://docs.googleapis.com', reason: 'insufficientPermissions' },
])('it keeps the original refusal for $reason at $origin', (row) => {
  const error = toRefusedError(
    { kind: 'refused', status: 403, reasons: [row.reason], changed: 'nothing' },
    row.origin,
  );

  expect(error).toMatchObject({
    message: `Google refused it (403, ${row.reason}).`,
    changed: 'nothing',
  });
});
