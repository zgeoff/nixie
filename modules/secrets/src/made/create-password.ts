import { randomInt } from 'node:crypto';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { PasswordLimits } from '../types.ts';

// No characters that look alike in print, such as l and 1.
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!#$%&*+-=?@^_~';
const USUAL_LENGTH = 24;
const SHORTEST = 8;
const LONGEST = 64;

// Makes a password within the site's limits, with at least one character of each group they allow.
// Each character is drawn without bias from the system's random source.
export function createPassword(limits: PasswordLimits): string {
  const maxLength = limits.maxLength ?? USUAL_LENGTH;

  if (!Number.isInteger(maxLength) || maxLength < SHORTEST || maxLength > LONGEST) {
    throw new SecretRefusedError(
      `nixie makes a password for a site that takes ${SHORTEST} to ${LONGEST} characters`,
    );
  }

  const groups =
    limits.symbols === false ? [LOWER, UPPER, DIGITS] : [LOWER, UPPER, DIGITS, SYMBOLS];

  const length = Math.min(maxLength, USUAL_LENGTH);
  const all = groups.join('');
  const drawn = Array.from({ length }, (_, index) => pickCharacter(groups[index] ?? all));

  return shuffle(drawn).join('');
}

function pickCharacter(alphabet: string): string {
  return alphabet.charAt(randomInt(alphabet.length));
}

// Puts each character in a random place, so the first ones don't tell their group.
function shuffle(characters: readonly string[]): readonly string[] {
  const left = [...characters];

  return characters.flatMap(() => left.splice(randomInt(left.length), 1));
}
