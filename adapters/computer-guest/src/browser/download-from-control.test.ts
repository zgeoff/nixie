import { expect, test } from 'bun:test';
import { buildDownloadName } from './download-from-control.ts';

test.each([
  { suggested: 'report.pdf', name: 'report.pdf' },
  { suggested: '../../etc/passwd', name: '_.._etc_passwd' },
  { suggested: '..', name: 'download' },
  { suggested: '.bashrc', name: 'bashrc' },
  { suggested: String.raw`a\b`, name: 'a_b' },
  { suggested: 'a\0b\nc', name: 'a_b_c' },
  { suggested: '', name: 'download' },
])('#buildDownloadName turns $suggested into $name', (row) => {
  expect(buildDownloadName(row.suggested)).toBe(row.name);
});
