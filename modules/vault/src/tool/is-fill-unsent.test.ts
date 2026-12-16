import { expect, test } from 'bun:test';
import type { CallResult } from '@heynixie/connectors/computer';
import { isFillUnsent } from './is-fill-unsent';

test.each<{ title: string; result: CallResult; isUnsent: boolean }>([
  { title: 'a computer in use', result: { status: 'busy' }, isUnsent: true },
  { title: 'a computer that is moving', result: { status: 'moving' }, isUnsent: true },
  {
    title: 'a guest that refused before it filled',
    result: {
      status: 'reply',
      refusal: null,
      reply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'no_field',
        origin: null,
        hasFilled: false,
        stoppedAt: 'checks',
        report: null,
      },
    },
    isUnsent: true,
  },
  {
    title: 'a guest that refused with failed before it filled',
    result: {
      status: 'reply',
      refusal: null,
      reply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'failed',
        origin: null,
        hasFilled: false,
        stoppedAt: 'checks',
        report: null,
      },
    },
    isUnsent: true,
  },
  {
    title: 'a guest that refused after the page moved during the fill',
    result: {
      status: 'reply',
      refusal: null,
      reply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'page_changed',
        origin: null,
        hasFilled: true,
        stoppedAt: 'typing',
        report: null,
      },
    },
    isUnsent: false,
  },
  {
    title: 'a guest that refused after the submit control went once the password was filled',
    result: {
      status: 'reply',
      refusal: null,
      reply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'stale_element',
        origin: null,
        hasFilled: true,
        stoppedAt: 'typing',
        report: null,
      },
    },
    isUnsent: false,
  },
  {
    title: 'a guest that ran out of time',
    result: { status: 'failed', message: 'timed out' },
    isUnsent: false,
  },
  { title: 'a guest killed for memory', result: { status: 'out_of_memory' }, isUnsent: false },
])('it reads $title as unsent: $isUnsent', (row) => {
  expect(isFillUnsent(row.result)).toBe(row.isUnsent);
});
