import type { ResticCall, ResticEnd } from './restic/types.ts';

export async function startRestic(call: ResticCall): Promise<ResticEnd> {
  const child = Bun.spawn([...call.command], {
    env: { ...call.env },
    stdin: call.stdinPath === null ? 'ignore' : Bun.file(call.stdinPath),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, stdout, stderr };
}
