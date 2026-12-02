import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { parseEnrolmentCode } from './parse-enrolment-code';
import { runHostCLI } from './run-host-cli';

// Issues a sign-in code with `nixie enrol-code` on the target's host, or a device code with
// `device`. The code joins the run's secrets before the caller can write it anywhere, so the run's
// log and evidence show it redacted.
export async function runEnrolCode(
  ctx: Pick<DriveContext, 'target' | 'endpoints' | 'exec' | 'secrets'>,
  kind: 'browser' | 'device',
): Promise<{ code: string }> {
  const args = kind === 'device' ? ['enrol-code', 'device'] : ['enrol-code'];

  const printed = await runHostCLI(ctx, args);

  const code = parseEnrolmentCode(printed);

  if (code === null) {
    throw new WringerError('check-failed', { message: 'nixie enrol-code printed no code' });
  }

  ctx.secrets.add({ name: 'enrol-code', value: code });

  return { code };
}
