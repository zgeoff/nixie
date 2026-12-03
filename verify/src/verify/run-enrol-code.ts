import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { parseEnrolmentCode } from './parse-enrolment-code';
import { runHostCLI } from './run-host-cli';
import type { EnrolKind } from './types';

// Issues a sign-in code with `nixie enrol-code` on the target's host, or a device code with
// `device`.
export async function runEnrolCode(
  ctx: Pick<DriveContext, 'target' | 'endpoints' | 'exec'>,
  kind: EnrolKind,
): Promise<{ code: string }> {
  const args = kind === 'device' ? ['enrol-code', 'device'] : ['enrol-code'];

  const printed = await runHostCLI(ctx, args);

  const code = parseEnrolmentCode(printed);

  if (code === null) {
    throw new WringerError('check-failed', { message: 'nixie enrol-code printed no code' });
  }

  return { code };
}
