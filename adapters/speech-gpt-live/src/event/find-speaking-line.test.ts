import { expect, test } from 'bun:test';
import { findSpeakingLine } from './find-speaking-line';

test.each<{
  name: string;
  lines: {
    name: string;
    isPlaying: boolean;
    isCutting: boolean;
    isCut: boolean;
    startMs: number | null;
  }[];
  atMs: number;
  expected: string | undefined;
}>([
  {
    name: 'the one line playing',
    lines: [{ name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 }],
    atMs: 5400,
    expected: 'a',
  },
  {
    name: 'the later of 2 overlapping answers, sent in order',
    lines: [
      { name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 },
      { name: 'b', isPlaying: true, isCutting: false, isCut: false, startMs: 5600 },
    ],
    atMs: 6000,
    expected: 'b',
  },
  {
    name: 'the later of 2 overlapping answers, acknowledged out of order',
    lines: [
      { name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5600 },
      { name: 'b', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 },
    ],
    atMs: 6000,
    expected: 'a',
  },
  {
    name: 'the earlier answer, for a moment before the later one started',
    lines: [
      { name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 },
      { name: 'b', isPlaying: true, isCutting: false, isCut: false, startMs: 5600 },
    ],
    atMs: 5200,
    expected: 'a',
  },
  {
    name: 'a line that waits on its cut',
    lines: [{ name: 'a', isPlaying: false, isCutting: true, isCut: false, startMs: 5000 }],
    atMs: 5400,
    expected: 'a',
  },
  {
    name: 'no line, once the cut is raised',
    lines: [{ name: 'a', isPlaying: false, isCutting: true, isCut: true, startMs: 5000 }],
    atMs: 5400,
    expected: undefined,
  },
  {
    name: 'no line, once the later of 2 overlapping answers is cut',
    lines: [
      { name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 },
      { name: 'b', isPlaying: true, isCutting: true, isCut: true, startMs: 5600 },
    ],
    atMs: 6200,
    expected: undefined,
  },
  {
    name: 'no line, once the later of 2 answers has ended',
    lines: [
      { name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: 5000 },
      { name: 'b', isPlaying: false, isCutting: false, isCut: false, startMs: 5600 },
    ],
    atMs: 6200,
    expected: undefined,
  },
  {
    name: 'no line, for one the provider has not acknowledged',
    lines: [{ name: 'a', isPlaying: true, isCutting: false, isCut: false, startMs: null }],
    atMs: 5400,
    expected: undefined,
  },
])('it finds $name', (row) => {
  expect(findSpeakingLine(row.lines, row.atMs)?.name).toBe(row.expected);
});
