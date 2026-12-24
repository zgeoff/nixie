interface ClientResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const deadlineMs = 25_000;

// Runs a script in sqlite3 on the store, which it can only read. `-readonly` opens the file so, and
// `-safe` refuses each statement and command that reaches another file, such as `attach`,
// `vacuum into` and `.shell`. A child process runs it, so a slow query holds up nothing else.
export async function runDatabaseClient(dataPath: string, script: string): Promise<ClientResult> {
  const child = Bun.spawn(['sqlite3', '-safe', '-json', '-readonly', dataPath], {
    env: { PATH: process.env['PATH'] ?? '' },
    stdin: new Blob([script]),
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: deadlineMs,
    killSignal: 'SIGKILL',
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);

  return child.signalCode === null
    ? { exitCode, stdout, stderr }
    : {
        exitCode: 1,
        stdout: '',
        stderr: `the query ran past ${String(deadlineMs / 1000)} seconds`,
      };
}
