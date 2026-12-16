import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeRuleCandidate } from './write-rule-candidate.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-rules-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder };
}

test('it writes the candidate into a new folder, readable only by its owner', () => {
  const ctx = setupTest();
  const path = writeRuleCandidate(join(ctx.folder, 'from-v1'), 'clock:\n  outcome: allow\n');

  expect({
    path,
    text: readFileSync(path, 'utf8'),
    mode: statSync(path).mode & 0o777,
  }).toStrictEqual({
    path: join(ctx.folder, 'from-v1', 'v1-rules.yaml'),
    text: 'clock:\n  outcome: allow\n',
    mode: 0o600,
  });
});

test('it refuses a folder that already exists, and writes nothing there', () => {
  const ctx = setupTest();
  const live = join(ctx.folder, 'rules');

  mkdirSync(live);

  expect(() => writeRuleCandidate(live, 'clock:\n  outcome: allow\n')).toThrow();
  expect(readdirSync(live)).toStrictEqual([]);
});

test('it removes the folder it created when the file in it fails to open, and keeps the folder above', () => {
  const ctx = setupTest();
  const parent = join(ctx.folder, ...Array.from({ length: 16 }, () => 'p'.repeat(238)));
  const target = join(parent, 'r'.repeat(4084 - parent.length));

  mkdirSync(parent, { recursive: true });

  expect(() => writeRuleCandidate(target, 'clock:\n  outcome: allow\n')).toThrow(/ENAMETOOLONG/u);

  expect({ target: existsSync(target), parent: readdirSync(parent) }).toStrictEqual({
    target: false,
    parent: [],
  });
});
