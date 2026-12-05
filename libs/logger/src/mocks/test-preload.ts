import { afterEach } from 'bun:test';
import { reset } from '@logtape/logtape';

// A test process runs many files in one module graph, and LogTape refuses a second configure, so a
// line log that one test leaves in place would fail the next file's start.
afterEach(async () => {
  await reset();
});
