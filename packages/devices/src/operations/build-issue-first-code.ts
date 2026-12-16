import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { SESSION_IDLE_MS } from '../constants.ts';
import { parseNoInput } from '../inputs/parse-no-input.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import type { IssuedFirstCode, NoInput } from '../types.ts';

// The operator's way in: a code issued while no device has a live session. Once one does, codes
// come only from a signed-in device.
export function buildIssueFirstCode(): Operation<NoInput, IssuedFirstCode> {
  return operation<NoInput, IssuedFirstCode>({
    parse: parseNoInput,
    run(tx) {
      const live = tx.get(
        'SELECT 1 FROM devices_sessions WHERE revoked_at_ms IS NULL AND last_used_at_ms >= ? LIMIT 1',
        tx.nowMs - SESSION_IDLE_MS,
      );

      if (live !== undefined) {
        return { kind: 'has-sessions' };
      }

      return writeIssuedCode(tx, { issuedBy: null, actionDigest: null });
    },
  });
}
