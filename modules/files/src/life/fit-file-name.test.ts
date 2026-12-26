import { expect, test } from 'bun:test';
import { fitFileName } from './fit-file-name.ts';

test.each([
  { title: 'a plain name', given: 'plan (2).pdf', name: 'plan (2).pdf' },
  { title: 'a path with slashes', given: 'beds/../north/plan.pdf', name: 'plan.pdf' },
  { title: 'a path with backslashes', given: String.raw`C:\beds\plan.pdf`, name: 'plan.pdf' },
  { title: 'control characters', given: 'pl\tan\u{7F}.pdf\n', name: 'pl an .pdf ' },
  { title: 'nothing', given: '', name: 'file' },
  { title: 'a folder alone', given: 'beds/', name: 'file' },
  { title: 'only control characters', given: '\r\n', name: 'file' },
  { title: '256 characters', given: 'é'.repeat(256), name: 'é'.repeat(255) },
  { title: '256 pairs', given: '🌱'.repeat(256), name: '🌱'.repeat(255) },
])('#fitFileName keeps $title as a bare name', (row) => {
  expect(fitFileName(row.given)).toBe(row.name);
});
