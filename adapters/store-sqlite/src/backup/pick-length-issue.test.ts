import { expect, test } from 'bun:test';
import { pickLengthIssue } from './pick-length-issue.ts';

interface HeaderFields {
  readonly pageSize: number;
  readonly pages: number;
  readonly changes: number;
  readonly countedAt: number;
}

function setupTest() {
  return {
    // The first 100 bytes of a database file, as SQLite's file format lays them out.
    buildHeader: (fields: HeaderFields) => {
      const header = new Uint8Array(100);
      const view = new DataView(header.buffer);

      header.set(new TextEncoder().encode('SQLite format 3\0'));
      view.setUint16(16, fields.pageSize);
      view.setUint32(24, fields.changes);
      view.setUint32(28, fields.pages);
      view.setUint32(92, fields.countedAt);

      return header;
    },
  };
}

test.each([
  { name: 'pages of 4096 bytes', pageSize: 4096, pages: 3, bytes: 12_288 },
  { name: 'pages of 512 bytes', pageSize: 512, pages: 5, bytes: 2560 },
  {
    name: 'pages of 65536 bytes, which the header gives as 1',
    pageSize: 1,
    pages: 2,
    bytes: 131_072,
  },
])('it finds nothing wrong with a file as long as its header says, in $name', (row) => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ ...row, changes: 7, countedAt: 7 });

  expect(pickLengthIssue(header, row.bytes)).toBeNull();
});

test.each([
  { name: 'the last byte', bytes: 12_287 },
  { name: 'the whole last page', bytes: 8192 },
])('it says that a file was cut short when $name is missing', (row) => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ pageSize: 4096, pages: 3, changes: 7, countedAt: 7 });

  expect(pickLengthIssue(header, row.bytes)).toStrictEqual({
    kind: 'short',
    reason: `the file was cut short, to ${String(row.bytes)} of its 12288 bytes`,
  });
});

test('it says that a file is longer than its header says', () => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ pageSize: 4096, pages: 3, changes: 7, countedAt: 7 });

  expect(pickLengthIssue(header, 16_384)).toStrictEqual({
    kind: 'long',
    reason: 'the file has 16384 bytes, and its header says 12288',
  });
});

test.each([
  { name: 'was written before the last change', pages: 2, changes: 8, countedAt: 7 },
  { name: 'is missing', pages: 0, changes: 7, countedAt: 7 },
])('it takes a file of whole pages when the page count $name', (row) => {
  const ctx = setupTest();

  expect(pickLengthIssue(ctx.buildHeader({ ...row, pageSize: 4096 }), 12_288)).toBeNull();
});

test('it finds a cut inside a page when the page count is out of date', () => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ pageSize: 4096, pages: 2, changes: 8, countedAt: 7 });

  expect(pickLengthIssue(header, 12_287)).toStrictEqual({
    kind: 'short',
    reason: 'the file was cut short, in the middle of a page',
  });
});

test('it says that a file was cut short inside its header', () => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ pageSize: 4096, pages: 3, changes: 7, countedAt: 7 });

  expect(pickLengthIssue(header.subarray(0, 60), 60)).toStrictEqual({
    kind: 'short',
    reason: 'the file was cut short, in the middle of a page',
  });
});

test('it leaves a file that is no database for SQLite to refuse', () => {
  const header = new TextEncoder().encode('plain text, '.repeat(9));

  expect(pickLengthIssue(header, 5000)).toBeNull();
});

test('it leaves a header with an impossible page size for SQLite to refuse', () => {
  const ctx = setupTest();
  const header = ctx.buildHeader({ pageSize: 0, pages: 3, changes: 7, countedAt: 7 });

  expect(pickLengthIssue(header, 12_288)).toBeNull();
});
