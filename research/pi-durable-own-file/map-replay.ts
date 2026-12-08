import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Sorts nixie's tools by the `replay` flag each would get in the library, from the 2 facts a tool
// declares in its source file: how it runs, `direct` or `queued`, and its effects. It reads source
// text and runs no tool, so a direct tool whose effects sit in another file is listed apart.
//
// - A queued tool only writes an action proposal. nixie's action queue returns the earlier action
//   for a rerun of the call only when the rerun comes from the same task, with an equal action
//   hash, and from the same step or while the action is pending or unknown: `safe` under that
//   condition. The scan checks none of it.
// - A direct tool whose effects are `read` or `fetch` changes nothing: `safe`.
// - Any other direct tool changes something when it runs: `unsafe`. The library never reruns it,
//   and writes an `interrupted` error result when a process dies after the tool finished and
//   before its result was stored.
const root = join(import.meta.dir, '..', '..');
const listed = Bun.spawnSync(
  ['git', 'grep', '-l', "execution: '", '--', 'modules', 'adapters', 'apps/server/src', ':!*.test.ts', ':!**/test-utils/**'],
  { cwd: root },
);
const files = listed.stdout.toString().trim().split('\n');
const groups: Record<string, string[]> = {
  'queued: safe under a condition': [],
  'direct, reads only: safe': [],
  'direct, changes something: unsafe': [],
  'direct, effects declared in another file: not sorted': [],
};
const unsafeByEffect: Record<string, number> = {};

for (const file of files) {
  const source = readFileSync(join(root, file), 'utf8');
  const execution = /execution: '(direct|queued)'/u.exec(source)?.[1];
  const effects = /effects: \[([^\]]*)\]/u.exec(source)?.[1];
  const name = /name: '([a-z_.]+)'/u.exec(source)?.[1] ?? file;

  if (execution === 'queued') {
    groups['queued: safe under a condition']?.push(name);
  } else if (effects === undefined || effects.includes('...')) {
    groups['direct, effects declared in another file: not sorted']?.push(name);
  } else {
    const names = [...effects.matchAll(/'([a-z_]+)'/gu)].map((match) => match[1] ?? '');

    if (names.every((effect) => effect === 'read' || effect === 'fetch')) {
      groups['direct, reads only: safe']?.push(name);
    } else {
      groups['direct, changes something: unsafe']?.push(name);

      for (const effect of names) {
        unsafeByEffect[effect] = (unsafeByEffect[effect] ?? 0) + 1;
      }
    }
  }
}

const result = {
  files: files.length,
  counts: Object.fromEntries(Object.entries(groups).map(([group, names]) => [group, names.length])),
  unsafeByEffect,
  groups,
};
mkdirSync(join(import.meta.dir, 'runs'), { recursive: true });
writeFileSync(join(import.meta.dir, 'runs', 'map-replay.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ files: result.files, counts: result.counts, unsafeByEffect }, null, 2));
console.log(groups['direct, changes something: unsafe']?.join(' '));
