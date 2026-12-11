import { modelAnswerSchema } from '@heynixie/wire/loop';
import { z } from 'zod';

// The bundler keeps a schema built at module level, so a release bundle would hold these names.
export function buildNixieOperationSchemas() {
  // an image of a message, with its bytes in base64
  const imageSchema = z.object({ mediaType: z.string(), data: z.base64() });

  const heardSchema = z.object({
    kind: z.literal('heard'),
    text: z.string(),
    startedAtMs: z.number(),
    endedAtMs: z.number(),
  });

  const spokeSchema = z.object({
    kind: z.literal('spoke'),
    text: z.string(),
    heardChars: z.number(),
  });

  const handOffSchema = z.object({
    kind: z.literal('hand_off'),
    handOffID: z.string(),
    request: z.string(),
  });

  const cutSchema = z.object({
    kind: z.literal('cut'),
    handOffID: z.string(),
    heardChars: z.number(),
  });

  const answerPlayedSchema = z.object({
    kind: z.literal('answer_played'),
    handOffID: z.string(),
    firstAudioMs: z.number(),
    isCutOffByLayer: z.boolean(),
    isInterruptedByYou: z.boolean(),
  });

  // an answer held for an abort goes out only when the host aborts its request, and one held for a
  // release never goes out, since no operation releases it
  const loopAnswerReplySchema = z.object({
    kind: z.literal('answer'),
    answer: modelAnswerSchema,
    when: z.enum(['at_once', 'on_abort', 'on_release']).exactOptional(),
  });

  const loopCloseReplySchema = z.object({
    kind: z.literal('close'),
    at: z.enum(['request', 'start']).exactOptional(),
  });

  const loopReplySchema = z.discriminatedUnion('kind', [
    loopAnswerReplySchema,
    loopCloseReplySchema,
  ]);

  const speechEventSchema = z.discriminatedUnion('kind', [
    heardSchema,
    spokeSchema,
    handOffSchema,
    cutSchema,
    answerPlayedSchema,
  ]);

  // the fake provider a credential test reaches, and the credentials it connects
  const credentialProviderSchema = z.object({
    ca: z.string(),
    origin: z.string(),
    tokenURL: z.string(),
    revokeURL: z.string(),
    clientCredentialID: z.string(),
    tokenCredentialID: z.string(),
  });

  return {
    sendMessage: z.object({
      thread: z.string(),
      text: z.string(),
      images: z.array(imageSchema).exactOptional(),
    }),

    // A test that names the task can arm a fault point for it before the task exists.
    createTask: z.object({ brief: z.string(), taskID: z.string().exactOptional() }),
    finishTask: z.object({ taskID: z.string() }),
    controlTask: z.object({
      taskID: z.string(),
      control: z.enum(['pause', 'resume', 'stop', 'restart', 'close', 'interrupt']),
    }),
    releaseWriterLock: z.null(),

    // a return of a deferred proposal for a generation that the test names, as a return that a
    // slow writer of an earlier generation would still send
    returnProposal: z.object({
      proposalID: z.string(),
      shortID: z.string(),
      generation: z.int().positive(),
      thread: z.string(),
    }),

    // a note that the harness writes and forgets as a tool call would, so its session cleanup runs
    // beside the call
    forgetNoteBeside: z.null(),

    // a call that the user started and connected, on the harness's speech layer
    placeHarnessCall: z.null(),

    // a call that rings, with no device carrying it yet, which returns its call ID
    ringHarnessCall: z.null(),

    // a push subscription of a browser on the harness's push service, for a run that opens no
    // browser to subscribe
    subscribeHarnessPush: z.null(),

    // the sentence, the link and the payload a browser receives of each push that the harness's
    // push service took, oldest first
    readHarnessPushes: z.null(),

    // an event that the speech layer's session raises, as the provider would
    emitSpeech: z.object({ sessionID: z.string(), event: speechEventSchema }),

    // what the speech layer was asked to do, in order
    readSpeechCalls: z.null(),

    // the name of each tool in the registry that the tool endpoint serves
    readRegisteredTools: z.null(),

    // the owner's approval of each open MCP proposal of one change, which takes a passkey on the page
    approveMcp: z.null(),

    // the owner's approval of each open mandate proposal, which takes a passkey on the page
    approveMandate: z.null(),

    // an entry that the vault page would add after a passkey tap, and the owner's approval of a sign-in
    addVaultEntry: z.object({
      label: z.string(),
      origin: z.string(),
      username: z.string(),
      password: z.string(),
    }),
    approveSignIn: z.null(),

    // a card that the vault page would add after a passkey tap, which returns its short ID
    addVaultCard: z.object({
      label: z.string(),
      number: z.string(),
      expiry: z.string(),
      code: z.string(),
    }),

    // a site that the owner trusts, which the places page will add when it exists
    trustPlace: z.object({ domain: z.string(), trust: z.enum(['read', 'act']) }),

    // a mail that arrives at the assistant's own mailbox, on the in-memory host of a test build
    deliverMail: z.object({
      from: z.string(),
      subject: z.string(),
      text: z.string(),
      html: z.string().exactOptional(),
      messageID: z.string().exactOptional(),
      references: z.array(z.string()).exactOptional(),
    }),

    // a text that arrives at the assistant's own number, on the in-memory phone of a test build
    deliverText: z.object({ from: z.string(), body: z.string() }),

    // replies of the scripted loop guest, in request order; a close ends the guest's channel
    addLoopReplies: z.object({ replies: z.array(loopReplySchema) }),

    // the input of each request frame that the scripted loop guest took, in order
    readLoopInputs: z.null(),

    // a kill of each loop guest that has not stopped, which returns how many it killed
    killLoopGuests: z.null(),

    // how many loop guests have not stopped, with no change to any of them
    countLoopGuests: z.null(),

    connectCredential: credentialProviderSchema,
    refreshCredential: credentialProviderSchema,
    readCredentialStatus: credentialProviderSchema,
    readCredentialToken: credentialProviderSchema,
    readCredentialKeys: z.null(),
    readCredentialMarks: z.null(),
    hasCredentialKey: z.object({ keyID: z.string() }),
    forgetCredential: credentialProviderSchema,
  };
}

type NixieOperationSchemas = ReturnType<typeof buildNixieOperationSchemas>;

export type NixieOperationArgs = {
  readonly [Name in keyof NixieOperationSchemas]: z.input<NixieOperationSchemas[Name]>;
};
