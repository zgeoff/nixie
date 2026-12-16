// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import { z } from 'zod';
import { apiImplementer } from '../api-implementer.ts';
import type { LiveHub } from '../live/create-live-hub.ts';
import { readDone } from '../read-done.ts';
import type { APIPorts } from '../types.ts';
import { requireCaller } from './require-caller.ts';

// The shapes the devices feature answers, read at the port, so a change there fails loudly here.
const enrolledSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('enrolled'), sessionID: z.string(), token: z.string() }),
  z.object({ kind: z.literal('invalid-code') }),
  z.object({ kind: z.literal('reused') }),
]);

const issuedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('issued'), code: z.string(), expiresAtMs: z.int() }),
  z.object({ kind: z.literal('reused') }),
  z.object({ kind: z.literal('caller-not-live') }),
]);

const listedSchema = z.array(
  z.object({
    sessionID: z.string(),
    deviceName: z.string().nullable(),
    createdAtMs: z.int(),
    lastUsedAtMs: z.int(),
  }),
);

const revokedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('revoked'), revokedAtMs: z.int() }),
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('reused') }),
  z.object({ kind: z.literal('caller-not-live') }),
]);

const signedOutSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('signed-out'), signedOutAtMs: z.int() }),
  z.object({ kind: z.literal('not-found') }),
]);

// The cookie and bearer handling of v1's sessions. The devices feature keeps every session, code
// and token, and its own checks decide each answer.
export function createSessionProcedures(ports: APIPorts, hub: LiveHub) {
  const call = ports.callAs(ports.owner);

  return {
    enrol: apiImplementer.sessions.enrol.handler(async (options) => {
      const errors = options.errors;
      const input = options.input;

      const result = await call('devices.enrol', {
        clientActionID: input.clientActionID,
        code: input.code,
        deviceName: input.deviceName,
      });

      const enrolled = enrolledSchema.parse(readDone(result, errors));

      if (enrolled.kind === 'invalid-code') {
        throw errors.ENROLMENT_CODE_INVALID();
      }

      if (enrolled.kind === 'reused') {
        throw errors.CLIENT_ACTION_ID_REUSED();
      }

      if (input.tokenDelivery === 'bearer') {
        return { sessionID: enrolled.sessionID, token: enrolled.token };
      }

      options.context.resHeaders?.append('set-cookie', renderSessionCookie(enrolled.token));

      return { sessionID: enrolled.sessionID };
    }),

    issueCode: apiImplementer.sessions.issueCode.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context, errors);

      const result = await call('devices.issue-code', {
        clientActionID: options.input.clientActionID,
        callerSessionID: caller.sessionID,
      });

      const issued = issuedSchema.parse(readDone(result, errors));

      if (issued.kind === 'reused') {
        throw errors.CLIENT_ACTION_ID_REUSED();
      }

      if (issued.kind === 'caller-not-live') {
        throw errors.UNAUTHORIZED();
      }

      return { code: issued.code, expiresAtMs: issued.expiresAtMs };
    }),

    list: apiImplementer.sessions.list.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context, errors);

      const result = await call('devices.list', {});

      const listed = listedSchema.parse(readDone(result, errors));

      return {
        sessions: listed.map((session) => ({
          sessionID: session.sessionID,
          deviceName: session.deviceName,
          createdAtMs: session.createdAtMs,
          lastUsedAtMs: session.lastUsedAtMs,
          current: session.sessionID === caller.sessionID,
        })),
      };
    }),

    revoke: apiImplementer.sessions.revoke.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context, errors);

      const result = await call('devices.revoke', {
        clientActionID: options.input.clientActionID,
        callerSessionID: caller.sessionID,
        sessionID: options.input.sessionID,
      });

      const revoked = revokedSchema.parse(readDone(result, errors));

      if (revoked.kind === 'not-found') {
        throw errors.SESSION_NOT_FOUND();
      }

      if (revoked.kind === 'reused') {
        throw errors.CLIENT_ACTION_ID_REUSED();
      }

      if (revoked.kind === 'caller-not-live') {
        throw errors.UNAUTHORIZED();
      }

      hub.endSession(options.input.sessionID);

      if (options.input.sessionID === caller.sessionID && caller.tokenSource === 'cookie') {
        options.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
      }

      return { revokedAtMs: revoked.revokedAtMs };
    }),

    signOut: apiImplementer.sessions.signOut.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context, errors);

      const result = await call('devices.sign-out', { sessionID: caller.sessionID });

      const signedOut = signedOutSchema.parse(readDone(result, errors));

      if (signedOut.kind === 'not-found') {
        throw errors.UNAUTHORIZED();
      }

      hub.endSession(caller.sessionID);

      if (caller.tokenSource === 'cookie') {
        options.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
      }

      return { signedOutAtMs: signedOut.signedOutAtMs };
    }),
  };
}
