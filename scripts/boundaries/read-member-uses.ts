import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { $ } from 'bun';
import { collectMemberUses } from './collect-member-uses.ts';
import type { MemberUses } from './types.ts';

// What is in the repo beside product code: tests and their helpers, and the second distribution,
// which only proves that the packages serve more than one.
const OTHER_CODE = [
  ':!*.test.ts',
  ':!*.test.tsx',
  ':!*.d.ts',
  ':!*/test-utils/*',
  ':!*/test-utils.ts',
  ':!apps/nixie/e2e/*',
  ':!apps/small/*',
];

// The members that product code reads and sets.
export async function readMemberUses(root: string): Promise<MemberUses> {
  const parser = await readOxcParser();

  const folders = ['modules', 'libs', 'adapters', 'apps'];
  const code = folders.flatMap((folder) => [`${folder}/*.ts`, `${folder}/*.tsx`]);

  const listed = await $`git ls-files -- ${code} ${OTHER_CODE}`.cwd(root).text();

  const uses = { read: new Set<string>(), set: new Set<string>() };

  // One file at a time, because the syntax trees of the whole repo take a few GB.
  for (const file of listed.split('\n').filter((line) => line !== '')) {
    const source = await Bun.file(join(root, file)).text();

    const found = collectMemberUses([parser.parseSync(file, source).program.body]);

    for (const name of found.read) {
      uses.read.add(name);
    }

    for (const name of found.set) {
      uses.set.add(name);
    }
  }

  return uses;
}
