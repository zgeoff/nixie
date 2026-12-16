import type { ResticProcess, ResticStart } from './restic/run-restic';

// Starts the restic process: the one place the job spawns a program.
export function startRestic(start: ResticStart): ResticProcess {
  return Bun.spawn([...start.command], {
    env: { ...start.env },
    stdin: start.stdinPath === undefined ? 'ignore' : Bun.file(start.stdinPath),
    stdout: 'pipe',
    stderr: 'pipe',
  });
}
