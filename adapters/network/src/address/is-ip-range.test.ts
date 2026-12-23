import { expect, test } from 'bun:test';
import { openNetwork } from '../open-network.ts';
import { isIPRange } from './is-ip-range.ts';

test.each([
  { text: '203.0.113.7', isRange: true },
  { text: '203.0.113.7/24', isRange: true },
  { text: '2001:db8::7/64', isRange: true },
  { text: '2001:db8::7', isRange: true },
  { text: '0.0.0.0/0', isRange: true },
  { text: 'host.example', isRange: false },
  { text: '999.1.1.1', isRange: false },
  { text: '203.0.113.7/33', isRange: false },
  { text: '2001:db8::/129', isRange: false },
  { text: '203.0.113.7/', isRange: false },
  { text: '203.0.113.7/24/8', isRange: false },
  { text: '', isRange: false },
])('#isIPRange answers $isRange for "$text"', (row) => {
  expect(isIPRange(row.text)).toBe(row.isRange);
});

test.each(['203.0.113.7', '203.0.113.7/24', '2001:db8::7/64', '2001:db8::7', '0.0.0.0/0'])(
  '#openNetwork opens with %p denied, a range isIPRange takes',
  (range) => {
    expect(() =>
      openNetwork({
        resolveHost: () => Promise.resolve([]),
        deniedRanges: [range],
        hostAddresses: [],
        localOrigins: [],
      }),
    ).not.toThrow();
  },
);
