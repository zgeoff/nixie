import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { buildHostCLIArgv } from './build-host-cli-argv.ts';

// Runs one `nixie` host command on this machine, and returns what it printed.
export async function runHostCLI(
  ctx: Pick<DriveContext, 'endpoints' | 'exec'>,
  args: readonly string[],
): Promise<string> {
  const ran = await ctx.exec(buildHostCLIArgv(ctx.endpoints, args));

  if (ran.exitCode !== 0) {
    // nixie prints a refusal on stdout, and a crash on stderr
    const said = `${ran.stdout}${ran.stderr}`.trim();

    throw new WringerError('check-failed', {
      message: `nixie ${args.join(' ')} exited ${String(ran.exitCode)}: ${said}`,
    });
  }

  return ran.stdout;
}
