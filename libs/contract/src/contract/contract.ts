import { eventIterator } from '@orpc/contract';
import { z } from 'zod';
import { forbidden, open, signedIn } from './signed-in.ts';
import { digestResult, wireActionResult } from './wire-action-result.ts';
import { wireListing } from './wire-listing.ts';
import { wireLiveEvent } from './wire-live-event.ts';

const enrolmentIDSchema = z.string().trim().min(1).max(200);

// Kept as it came, so two IDs that differ at all name two presses.
const clientActionIDSchema = z.string().min(1).max(200);

const clientActionIDReused = {
  message: 'This client action ID was used for a different action',
};

const operationSchema = z.string().min(1).max(200);
const presenceSchema = z.object({ evidence: z.json() });
const sessionActorSchema = z.object({ id: z.string(), label: z.string() });

const currentSessionSchema = z.object({
  sessionID: z.string(),
  sessionKind: z.string(),

  // null when the name can't be read.
  deviceName: z.string().nullable(),
  actor: sessionActorSchema,
});

// The devices that were signed out, by name, this one among them.
const signedOutSchema = z.object({ ended: z.array(z.string().nullable()) });
const listedSchema = z.object({ operations: z.array(wireListing).readonly() });

// The whole hand-written contract. Every feature is reached through operations.act, so adding an
// operation changes nothing here; its types come from the generated operation types.
export const contract = {
  session: {
    // A cookie client gets the token in Set-Cookie and never sees it; a bearer client gets it once,
    // here. A retry with the same clientActionID and input answers the same session with a fresh
    // token that replaces the first.
    enrol: open
      .errors({
        ENROLMENT_CODE_INVALID: { message: 'The enrolment code is unknown, used or lapsed' },
        CLIENT_ACTION_ID_REUSED: clientActionIDReused,
        FORBIDDEN: forbidden,
      })
      .input(
        z.object({
          clientActionID: enrolmentIDSchema,
          code: z.string().min(1).max(100),
          deviceName: z.string().trim().min(1).max(100),
          tokenDelivery: z.enum(['cookie', 'bearer']),
        }),
      )
      .output(z.object({ sessionID: z.string(), token: z.string().optional() })),

    // The actor is the one this session acts as, so a client can tell its own actions and messages
    // apart.
    current: signedIn.input(z.object({})).output(currentSessionSchema),

    // It also signs out every device whose code this one made.
    signOut: signedIn.input(z.object({})).output(signedOutSchema),
  },
  operations: {
    list: signedIn.input(z.object({})).output(listedSchema),

    // clientActionID names one press of the session, and a read carries none. A repeat of the press
    // answers what the first became. presence is opaque evidence a transport that can verify it checks
    // against the input's digest; a nixie that verifies none acts without it.
    act: signedIn
      .errors({ CLIENT_ACTION_ID_REUSED: clientActionIDReused })
      .input(
        z.object({
          operation: operationSchema,
          input: z.unknown(),
          clientActionID: clientActionIDSchema.optional(),
          presence: presenceSchema.optional(),
          waitForOutcomeMs: z.int().min(0).max(30_000).optional(),
        }),
      )
      .output(wireActionResult),

    // What the press under this session's clientActionID became, or null when none began. It never
    // acts.
    find: signedIn
      .input(z.object({ operation: operationSchema, clientActionID: clientActionIDSchema }))
      .output(wireActionResult.nullable()),

    digest: signedIn
      .input(z.object({ operation: operationSchema, input: z.unknown() }))
      .output(digestResult),

    // Only image/png, image/jpeg, image/gif and image/webp keep their type; any other file comes as
    // application/octet-stream with its stored name, so a client downloads it and never opens it in
    // nixie's origin.
    download: signedIn
      .errors({
        NOT_DONE: { message: 'The action did not end done', data: wireActionResult },
        NOT_A_FILE: { message: 'The operation answers no file' },
      })
      .input(z.object({ operation: operationSchema, input: z.unknown() }))
      .output(z.file()),
  },
  live: {
    // The SSE last event ID wins over afterSeq. Previews come only when asked.
    follow: signedIn
      .errors({ NOT_FOUND: { message: 'The log has no event at this seq yet' } })
      .input(
        z.strictObject({
          afterSeq: z.int().nonnegative().optional(),
          previews: z.literal(true).optional(),
        }),
      )
      .output(eventIterator(wireLiveEvent)),

    // A page on screen says so on each change of its thread, and every minute. It adds no event.
    show: signedIn
      .errors({ NOT_FOUND: { message: 'This session has no open feed with this ID' } })
      .input(z.strictObject({ feedID: z.string(), threadID: z.string().nullable() }))
      .output(z.object({})),
  },
};
