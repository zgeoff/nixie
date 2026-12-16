import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOwnerToken } from './read-owner-token.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-owner-token-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'owner-token');

  return {
    path,
    writeToken: (text: string) => {
      writeFileSync(path, text);
    },
  };
}

test.each([
  [
    'a token with a trailing newline',
    'synthetic-owner-token-0123456789abcdef\n',
    'synthetic-owner-token-0123456789abcdef',
  ],
  [
    'a token with a trailing CRLF',
    'synthetic-owner-token-0123456789abcdef\r\n',
    'synthetic-owner-token-0123456789abcdef',
  ],
  [
    'a token with no newline',
    'synthetic-owner-token-0123456789abcdef',
    'synthetic-owner-token-0123456789abcdef',
  ],
])('it reads %s', (_name, text, token) => {
  const ctx = setupTest();

  ctx.writeToken(text);

  expect(readOwnerToken(ctx.path)).toStrictEqual({ kind: 'read', token });
});

test.each([
  ['a token shorter than 32 characters', 'short-token\n'],
  ['a token with a space', 'synthetic owner token 0123456789abcdef'],
  ['two lines', 'synthetic-owner-token-0123456789abcdef\nsecond-line'],
])('it refuses %s', (_name, text) => {
  const ctx = setupTest();

  ctx.writeToken(text);

  expect(readOwnerToken(ctx.path)).toMatchObject({ kind: 'refused' });
});

test('it refuses a path with no file, and names the path', () => {
  const ctx = setupTest();

  expect(readOwnerToken(ctx.path)).toStrictEqual({
    kind: 'refused',
    detail: `no owner token file at ${ctx.path}`,
  });
});
