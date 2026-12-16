import type { Feature, Operation } from '@heynixie/core';

// Every devices operation acts for the owner. Grant them only to the owner's client: a caller that
// can issue a code can enrol a device of its own.

export interface IssueCodeInput {
  readonly clientActionID: string;

  // The live session that asks for the code.
  readonly callerSessionID: string;
}

export type IssuedCode =
  | { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number }
  | { readonly kind: 'reused' }
  | { readonly kind: 'caller-not-live' };

export type IssuedFirstCode =
  | { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number }
  | { readonly kind: 'has-sessions' };

export interface IssuedOperatorCode {
  readonly kind: 'issued';
  readonly code: string;
  readonly expiresAtMs: number;
}

export interface EnrolInput {
  readonly clientActionID: string;
  readonly code: string;
  readonly deviceName: string;
}

export type Enrolled =
  | { readonly kind: 'enrolled'; readonly sessionID: string; readonly token: string }
  | { readonly kind: 'invalid-code' }
  | { readonly kind: 'reused' };

export interface CheckTokenInput {
  readonly token: string;
}

export type CheckedToken =
  | { readonly kind: 'live'; readonly sessionID: string }
  | { readonly kind: 'refused' };

export interface DeviceSessionView {
  readonly sessionID: string;

  // null when the sealed name would not open.
  readonly deviceName: string | null;
  readonly createdAtMs: number;
  readonly lastUsedAtMs: number;
}

export interface RevokeInput {
  readonly clientActionID: string;
  readonly callerSessionID: string;
  readonly sessionID: string;
}

export type Revoked =
  | { readonly kind: 'revoked'; readonly revokedAtMs: number }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'reused' }
  | { readonly kind: 'caller-not-live' };

export interface SignOutInput {
  readonly sessionID: string;
}

export type SignedOut =
  | { readonly kind: 'signed-out'; readonly signedOutAtMs: number }
  | { readonly kind: 'not-found' };

export type NoInput = Record<string, never>;

export interface DeviceOperations {
  readonly 'devices.issue-code': Operation<IssueCodeInput, IssuedCode>;
  readonly 'devices.issue-first-code': Operation<NoInput, IssuedFirstCode>;
  readonly 'devices.issue-operator-code': Operation<NoInput, IssuedOperatorCode>;
  readonly 'devices.enrol': Operation<EnrolInput, Enrolled>;
  readonly 'devices.check': Operation<CheckTokenInput, CheckedToken>;
  readonly 'devices.list': Operation<NoInput, DeviceSessionView[]>;
  readonly 'devices.revoke': Operation<RevokeInput, Revoked>;
  readonly 'devices.sign-out': Operation<SignOutInput, SignedOut>;
}

export type Devices = Feature<DeviceOperations>;

// Rows. Each secret is stored only as this feature's keyed fingerprint, never in the clear.

export interface SessionRow {
  readonly session_id: string;
  readonly code_id: string;
  readonly enrolled_event_id: string;
  readonly token_digest: string;
  readonly created_at_ms: number;
  readonly last_used_at_ms: number;
  readonly revoked_at_ms: number | null;
}

export interface CodeRow {
  readonly code_id: string;
  readonly code_digest: string;
  readonly issued_by: string | null;
  readonly expires_at_ms: number;
  readonly used_by: string | null;
}

export type ActionProcedure = 'issue-code' | 'enrol' | 'revoke';

export interface ActionRow {
  readonly procedure: ActionProcedure;

  // What the first call asked for: the issuing session, the enrolment's input digest, or the
  // revoked session.
  readonly input_key: string;
  readonly subject_id: string;
}

// Events. A session's events have the subject { type: 'device-session', id: sessionID }, and a
// code's events { type: 'enrolment-code', id: codeID }. The payloads hold no secret, only
// fingerprints of one.

interface CodeIssuedPayload {
  readonly codeDigest: string;
  readonly expiresAtMs: number;
  readonly issuedBy: string | null;
  readonly actionDigest: string | null;
}

interface CodeReplacedPayload {
  readonly codeDigest: string;
}

interface EnrolledPayload {
  readonly codeID: string;
  readonly deviceName: string;
  readonly tokenDigest: string;
  readonly actionDigest: string;
  readonly inputDigest: string;
}

interface TokenReplacedPayload {
  readonly tokenDigest: string;
}

interface RevokedPayload {
  readonly revokedBy: string;
  readonly actionDigest: string | null;
}

export type DeviceEvent =
  | { readonly kind: 'devices.code-issued'; readonly payload: CodeIssuedPayload }
  | { readonly kind: 'devices.code-replaced'; readonly payload: CodeReplacedPayload }
  | { readonly kind: 'devices.enrolled'; readonly payload: EnrolledPayload }
  | { readonly kind: 'devices.token-replaced'; readonly payload: TokenReplacedPayload }
  | { readonly kind: 'devices.used'; readonly payload: Record<string, never> }
  | { readonly kind: 'devices.revoked'; readonly payload: RevokedPayload };

export type DeviceEventKind = DeviceEvent['kind'];
