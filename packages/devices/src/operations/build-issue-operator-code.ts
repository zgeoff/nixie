import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseNoInput } from '../inputs/parse-no-input.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import type { IssuedOperatorCode, NoInput } from '../types.ts';

// The operator's way back in, as v1's host command: a code issued whether or not a device has a live
// session, so an owner who lost every device can enrol a new one. Give it only to a caller on the
// host, never to one that answers the network.
export function buildIssueOperatorCode(): Operation<NoInput, IssuedOperatorCode> {
  return operation<NoInput, IssuedOperatorCode>({
    parse: parseNoInput,
    run(tx) {
      return writeIssuedCode(tx, { issuedBy: null, actionDigest: null });
    },
  });
}
