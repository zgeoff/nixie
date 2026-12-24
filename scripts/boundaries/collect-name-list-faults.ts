import type { PublicNames } from './types.ts';

// Returns one line per name that only the list or only the code has, so that each new public name
// shows as a line of its own in a pull request.
export function collectNameListFaults(path: string, names: PublicNames): string[] {
  const fix = 'Run `bun run public-names`, and commit the list';

  const listed = new Set(names.listed);
  const expected = new Set(names.expected);

  const faults = [
    ...names.expected
      .filter((name) => !listed.has(name))
      .map((name) => `${path} lacks the public name ${name}. ${fix}`),
    ...names.listed
      .filter((name) => !expected.has(name))
      .map((name) => `${path} lists ${name}, which is no public name of the package. ${fix}`),
  ];

  const isSame = names.listed.join('\n') === names.expected.join('\n');

  return faults.length > 0 || isSame
    ? faults
    : [`${path} is out of order or repeats a name. ${fix}`];
}
