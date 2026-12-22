import { join } from 'node:path';

// Clears the browser with a `bun verify browser reset` of its own, because the run's supervisor
// refuses every call of a command that has passed its deadline.
export async function runBrowserReset(target: string): Promise<void> {
  const reset = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'verify.ts'), 'browser', 'reset', '--target', target],
    { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
  );

  if ((await reset.exited) !== 0) {
    process.stderr.write(
      'The enrolment code can still be on the page. Run `bun verify up --restart` before you read the page.\n',
    );
  }
}
