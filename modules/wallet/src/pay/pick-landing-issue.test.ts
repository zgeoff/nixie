import { expect, test } from 'bun:test';
import { pickLandingIssue } from './pick-landing-issue.ts';

test.each(['none', 'passed'] as const)(
  'it finds a payment paid on the shop’s site with no card field and a bank check %s',
  (bankCheck) => {
    expect(
      pickLandingIssue(
        { bankCheck, hasCardField: false, origin: 'https://shop.example' },
        'https://shop.example',
      ),
    ).toBeNull();
  },
);

test.each([
  {
    title: 'a bank check that timed out',
    landing: { bankCheck: 'timeout', hasCardField: false, origin: 'https://shop.example' },
    says: 'still be asking you to confirm it',
  },
  {
    title: 'a page that still asks for a card after a check',
    landing: { bankCheck: 'passed', hasCardField: true, origin: 'https://shop.example' },
    says: 'still asks for a card',
  },
  {
    title: 'a page that still asks for a card',
    landing: { bankCheck: 'none', hasCardField: true, origin: 'https://shop.example' },
    says: 'still asks for a card',
  },
  {
    title: 'a page on a payment site',
    landing: { bankCheck: 'none', hasCardField: false, origin: 'https://payments.example' },
    says: "left the shop's site",
  },
  {
    title: 'a page on a receipt site',
    landing: { bankCheck: 'none', hasCardField: false, origin: 'https://receipts.example' },
    says: "left the shop's site",
  },
] as const)('it can’t tell what came of $title', (row) => {
  expect(pickLandingIssue(row.landing, 'https://shop.example')).toContain(row.says);
});
