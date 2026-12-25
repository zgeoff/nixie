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

test.each([
  { title: 'letters of one byte', letter: 'a', kept: 236 },
  { title: 'letters of three bytes', letter: '報', kept: 78 },
  { title: 'letters of four bytes', letter: '\u{1F33F}', kept: 59 },
])('#buildDownloadName cuts a name of $title to 240 bytes and keeps its ending', (row) => {
  expect(buildDownloadName(`${row.letter.repeat(300)}.pdf`)).toBe(
    `${row.letter.repeat(row.kept)}.pdf`,
  );
});
