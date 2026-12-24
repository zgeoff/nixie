import { eventIterator } from '@orpc/contract';
import { z } from 'zod';
import { invalidResult } from './invalid-result.ts';
import { lockCopy } from './lock-copy.ts';
import { lockNeeds } from './lock-needs.ts';
import { lockView } from './lock-view.ts';
import { passkeyOptions } from './passkey-options.ts';
import { sessionLock } from './session-lock.ts';
import { forbidden, open, sessionLocked, signedIn } from './signed-in.ts';
import { tapAnswer } from './tap-answer.ts';
import { tapOptions } from './tap-options.ts';
import { tapRefusedWhy } from './tap-refused-why.ts';
import { wireActionResult } from './wire-action-result.ts';
import { wireListing } from './wire-listing.ts';
import { wireLiveEvent } from './wire-live-event.ts';

const enrolmentIDSchema = z.string().trim().min(1).max(200);

// Kept as it came, so two IDs that differ at all name two presses.
const clientActionIDSchema = z.string().min(1).max(200);

const clientActionIDReused = {
  message: 'This client action ID was used for a different action',
};

const operationSchema = z.string().min(1).max(200);

// What a passkey answered, as the browser gives it.
// key opens the one lock that session.askTap named, and nixie reads it only once the tap counts.
const tapSchema = z.object({
  evidence: z.json(),
  key: z.object({ lockID: z.string().max(200), key: z.string().max(200) }).optional(),
});

const tapPurposeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('act'), operation: operationSchema, input: z.unknown() }),
  z.object({ kind: z.literal('unlock'), lockNumber: z.int() }),
  z.object({ kind: z.literal('add-passkey') }),
]);

const askedPasskeySchema = z.object({ credentialID: z.string(), passkeyID: z.string() });

const askedTapSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('asked'),
    options: tapOptions,

    // Which passkey each credential in the options is.
    passkeys: z.array(askedPasskeySchema).readonly(),

    // null for an act that opens nothing locked.
    lock: lockNeeds.nullable(),
  }),
  z.object({ kind: z.literal('no-passkey') }),
  invalidResult,
]);

// What lets this session add a passkey: the host's code that signed it in, one that you typed, or a
// tap asked for with the purpose add-passkey.
const allowedBySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sign-in-code') }),
  z.object({ kind: z.literal('host-code'), code: z.string().min(1).max(100) }),
  z.object({ kind: z.literal('tap'), evidence: z.json() }),
]);

const passkeyRefusedSchema = z.object({
  kind: z.literal('refused'),
  why: z.enum([
    'bad-address',
    'other-address',
    'too-many',
    'bad-code',
    'code-used',
    'no-proof',
    'lapsed',
    'session-changed',
  ]),
});

const begunPasskeySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('begun'), options: passkeyOptions }),
  passkeyRefusedSchema,
]);

const endedNamesSchema = z.array(z.string().nullable()).readonly();

const addedPasskeySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('added'),
    passkeyID: z.string(),

    // The name of each passkey that this one replaced.
    ended: endedNamesSchema,
  }),
  passkeyRefusedSchema,
]);

const sessionActorSchema = z.object({ id: z.string(), label: z.string() });

const currentSessionSchema = z.object({
  sessionID: z.string(),
  sessionKind: z.string(),

  // null when the name can't be read.
  deviceName: z.string().nullable(),
  actor: sessionActorSchema,
  lock: sessionLock,
});

const unlockRefusedSchema = z.discriminatedUnion('why', [
  z.object({ kind: z.literal('refused'), why: tapRefusedWhy }),

  // The lock changed since the tap was asked for, and this is how it stands.
  z.object({ kind: z.literal('refused'), why: z.literal('newer-lock'), lock: sessionLock }),
]);

const unlockedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), lock: sessionLock }),
  unlockRefusedSchema,
]);

// The devices that were signed out, by name, this one among them.
const signedOutSchema = z.object({ ended: z.array(z.string().nullable()) });

const finishedSignInSchema = z.discriminatedUnion('kind', [
  // The page of nixie to open next.
  z.object({ kind: z.literal('finished'), to: z.string() }),
  z.object({
    kind: z.literal('refused'),
    reason: z.enum([
      // These three changed nothing, and the last one can be asked again.
      'not-found',
      'other-session',
      'try-again',

      // These ended the sign-in.
      'refused-by-you',
      'expired',
      'wrong-issuer',
      'other-account',
      'nothing-lasting',
      'removal-under-way',
      'provider-refused',
      'provider-unreachable',
      'not-kept',
    ]),
  }),
]);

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
        SESSION_LOCKED: sessionLocked,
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

    // The options for one tap, which covers this input and no other. One try uses them up.
    askTap: signedIn.input(z.object({ purpose: tapPurposeSchema })).output(askedTapSchema),

    // Opens the lock of that number, with a tap asked for with the purpose unlock.
    unlock: signedIn
      .input(z.object({ lockNumber: z.int(), evidence: z.json() }))
      .output(unlockedSchema),

    // Somebody touched the page. Null when that lock is no longer the current one. It adds no event but
    // one a minute.
    recordInput: signedIn
      .input(z.object({ lockNumber: z.int() }))
      .output(z.object({ locksAtMs: z.number().nullable() }).nullable()),

    // The options that the browser makes a passkey from. No code is spent until finishPasskey.
    beginPasskey: signedIn
      .input(z.object({ by: allowedBySchema, endsOthers: z.boolean() }))
      .output(begunPasskeySchema),

    // A retry with the same clientActionID answers the same passkey. A null label names it after this
    // browser.
    finishPasskey: signedIn
      .input(
        z.object({
          clientActionID: clientActionIDSchema,
          response: z.json(),
          label: z.string().trim().min(1).max(64).nullable(),

          // The new passkey's copy of the key that opens your locks, when the passkey that allowed it
          // holds one.
          lockCopy: lockCopy.optional(),
        }),
      )
      .output(addedPasskeySchema),

    // What nixie keeps of your locks, or null when none are set up.
    readLock: signedIn.input(z.object({})).output(lockView.nullable()),

    // Finishes a sign-in to an outside service that this session started, with what the service sent
    // the browser back with. issuer is the return's iss.
    finishSignIn: signedIn
      .input(
        z.object({
          state: z.string().min(1).max(200),
          code: z.string().max(8000).nullable(),
          error: z.string().max(1000).nullable(),
          issuer: z.string().max(2000).nullable(),
        }),
      )
      .output(finishedSignInSchema),
  },
  operations: {
    list: signedIn.input(z.object({})).output(listedSchema),

    // clientActionID names one press of the session, and a read carries none. A repeat of the press
    // answers what the first became. tap is the passkey's answer to the options that session.askTap gave
    // for this same input.
    act: signedIn
      .errors({ CLIENT_ACTION_ID_REUSED: clientActionIDReused })
      .input(
        z.object({
          operation: operationSchema,
          input: z.unknown(),
          clientActionID: clientActionIDSchema.optional(),
          tap: tapSchema.optional(),
          waitForOutcomeMs: z.int().min(0).max(30_000).optional(),
        }),
      )
      .output(z.discriminatedUnion('kind', [...wireActionResult.options, ...tapAnswer.options])),

    // What the press under this session's clientActionID became, or null when none began. It never
    // acts.
    find: signedIn
      .input(z.object({ operation: operationSchema, clientActionID: clientActionIDSchema }))
      .output(wireActionResult.nullable()),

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
