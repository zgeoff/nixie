import { expect, test } from 'bun:test';
import { isCardOnPage } from './is-card-on-page.ts';

test.each([
  { title: 'the list of approvals', path: '/approvals', isOnPage: true },
  { title: 'its own page', path: '/approvals/question-1', isOnPage: true },
  { title: 'its own page by its short ID', path: '/approvals/q1', isOnPage: true },
  { title: 'the page of another card', path: '/approvals/question-2', isOnPage: false },
  { title: 'any other page', path: '/notebook', isOnPage: false },
])('it says $isOnPage for $title', (row) => {
  expect(isCardOnPage({ id: 'question-1', shortID: 'q1' }, row.path)).toBe(row.isOnPage);
});
