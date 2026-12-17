import { readMemoryTmpdir } from './read-memory-tmpdir.ts';

// SQLite waits for the disk on every commit, and in memory that wait costs nothing, so each test's
// temp folder goes there when the host has room.
const memoryTmpdir = readMemoryTmpdir();

if (memoryTmpdir !== null) {
  process.env['TMPDIR'] = memoryTmpdir;
}
