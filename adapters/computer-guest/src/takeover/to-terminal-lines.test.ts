import { expect, test } from 'bun:test';
import { toTerminalLines } from './to-terminal-lines.ts';

test('it drops colour and title sequences', () => {
  expect(toTerminalLines('\u001B]0;user@host\u0007\u001B[32mok\u001B[0m done\n')).toBe('ok done');
});

test('it lets a carriage return overwrite the line and a backspace move the cursor back', () => {
  expect(toTerminalLines('loading 10%\rloading 90%\nabx\b \bc\n')).toBe('loading 90%\nabc');
});

test('it keeps the last 32 lines', () => {
  const raw = Array.from({ length: 40 }, (_, index) => `line ${String(index)}`).join('\n');
  const lines = toTerminalLines(raw).split('\n');

  expect([lines.length, lines[0], lines.at(-1)]).toStrictEqual([32, 'line 8', 'line 39']);
});

test('it gives nothing for an empty log', () => {
  expect(toTerminalLines('')).toBe('');
});

test.each([
  ['a clear-screen sequence', 'old output\u001B[2Jnew prompt'],
  ['a clear with scrollback', 'old output\u001B[3Jnew prompt'],
  ['the home and erase that clear prints', 'old output\u001B[H\u001B[Jnew prompt'],
  ['a full reset', 'old output\u001Bcnew prompt'],
])('it drops what %s wiped from the screen', (_name, raw) => {
  expect(toTerminalLines(raw)).toBe('new prompt');
});
