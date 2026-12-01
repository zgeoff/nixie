import { existsSync, readFileSync } from 'node:fs';
import { readTestArgs } from '@heynixie/testing';
import { readTestBundle } from '../test-utils/read-test-bundle';
import { isServerTestRun } from './is-server-test-run';

// Finding the test bundle hashes the workspace's sources, which takes seconds on a loaded host. A
// preload runs outside every test's limit, so the first test that starts nixie doesn't pay it.
// A host with no /proc reads the bundle, as a run that names no file does.
const testArgs = readTestArgs({
  readText: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null),
  parentPid: process.ppid,
});

if (isServerTestRun(testArgs ?? [])) {
  await readTestBundle(true);
}
