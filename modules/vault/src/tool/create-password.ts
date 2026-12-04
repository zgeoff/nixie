import type { PasswordRules } from './password-rules';
import { defaultPasswordLength } from './password-rules';

const lower = 'abcdefghijkmnopqrstuvwxyz';
const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const digits = '23456789';
const symbols = '!#$%&*+-=?@^_~';

// Makes a password within the site's rules: as long as the rules allow, up to 24 characters, with
// at least one lowercase letter, one uppercase letter and one digit, and one symbol unless the
// rules forbid symbols. Each character is drawn without bias from the system's random source.
export function createPassword(rules: PasswordRules | undefined): string {
  const length = Math.min(rules?.maxLength ?? defaultPasswordLength, defaultPasswordLength);

  const groups =
    rules?.symbols === false ? [lower, upper, digits] : [lower, upper, digits, symbols];

  const all = groups.join('');

  const characters = [
    ...groups.map((group) => pickCharacter(group)),
    ...Array.from({ length: length - groups.length }, () => pickCharacter(all)),
  ];

  for (let index = characters.length - 1; index > 0; index -= 1) {
    const other = pickIndex(index + 1);
    const kept = characters[index] ?? '';

    characters[index] = characters[other] ?? '';
    characters[other] = kept;
  }

  return characters.join('');
}

function pickCharacter(alphabet: string): string {
  return alphabet.charAt(pickIndex(alphabet.length));
}

// A random integer below `bound`, with the draws that would skew it thrown away
function pickIndex(bound: number): number {
  const range = 4_294_967_296;
  const limit = range - (range % bound);

  const draw = new Uint32Array(1);

  for (;;) {
    crypto.getRandomValues(draw);

    const value = draw[0] ?? 0;

    if (value < limit) {
      return value % bound;
    }
  }
}
