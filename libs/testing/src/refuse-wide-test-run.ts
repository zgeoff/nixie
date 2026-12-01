import { existsSync, readFileSync, statSync } from 'node:fs';
import { readTestArgs } from './test-run/read-test-args';
import { readWideRunRefusal } from './test-run/read-wide-run-refusal';

// The first preload, so a refused run stops before the others start servers and read bundles.
// Under `--no-isolate` a preload runs once per process, so the check sits at the top level and
// reads the whole command line, never the file that happens to load first.
const refusal = readWideRunRefusal({
  environment: process.env,
  args: readTestArgs({
    readText: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
    parentPid: process.ppid,
  }),
  cwd: process.cwd(),
  probeFile: (path) => existsSync(path) && statSync(path).isFile(),
});

if (refusal !== null) {
  process.stderr.write(refusal);
  process.exit(2);
}
