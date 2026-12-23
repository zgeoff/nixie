import type { CodeRow } from '../types.ts';

type AllowingCode = Pick<
  CodeRow,
  | 'ended_at_ms'
  | 'expires_at_ms'
  | 'issued_by'
  | 'issued_on'
  | 'passkey_id'
  | 'session_kind'
  | 'used_by'
>;

interface Asking {
  readonly sessionID: string;

  // The kind of the user's own browsers.
  readonly firstKind: string;
  readonly nowMs: number;
}

// Whether a sign-in code lets the session add a passkey. Only the host can make such a code, for one
// of the user's own browsers. It adds one passkey, in the browser it signed in or before it signed
// any in.
export function pickCodeAllowance(
  code: AllowingCode | undefined,
  asking: Asking,
): 'allowed' | 'bad-code' | 'code-used' {
  if (
    code === undefined ||
    code.issued_by !== null ||
    code.issued_on !== null ||
    (code.session_kind ?? asking.firstKind) !== asking.firstKind ||
    code.ended_at_ms !== null ||
    code.expires_at_ms <= asking.nowMs
  ) {
    return 'bad-code';
  }

  const isFree =
    code.passkey_id === null && (code.used_by === null || code.used_by === asking.sessionID);

  return isFree ? 'allowed' : 'code-used';
}
