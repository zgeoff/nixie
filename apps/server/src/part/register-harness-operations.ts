import { closeSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import type { APIContext } from '@heynixie/api';
import { runActionProposalAnswer, runMandateProposalAnswer } from '@heynixie/api';
import type { CallsContext } from '@heynixie/calls';
import { connectCall, startCall } from '@heynixie/calls';
import { seedRingingCall } from '@heynixie/calls/test-utils';
import { buildNoticePayload, writePushSubscription } from '@heynixie/channels';
import { readDevicePackages } from '@heynixie/devices';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { MemoryMailHost } from '@heynixie/mail/memory-host';
import { runMcpProposalAnswer } from '@heynixie/mcp';
import type { NotebookStore } from '@heynixie/notebook';
import type { FakePhoneProvider } from '@heynixie/phone/fake';
import { readPendingActionProposals } from '@heynixie/policy/action';
import type { PlaceContext } from '@heynixie/policy/place';
import {
  formatPlaceKey,
  readPlaces,
  writePlaceAdded,
  writePlaceChanged,
} from '@heynixie/policy/place';
import { proposalsReturnedCodec } from '@heynixie/proposals';
import type { ScriptedLoopGuest } from '@heynixie/sessions/test-utils';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import type { TasksContext } from '@heynixie/tasks/task';
import { createTask, writeTaskControl } from '@heynixie/tasks/task';
import type { HarnessLink } from '@heynixie/testing';
import { waitForCondition } from '@heynixie/testing';
import type { VaultService } from '@heynixie/vault';
import invariant from 'tiny-invariant';
import { buildNixieOperationSchemas } from './build-nixie-operation-schemas';
import { harnessPush } from './harness-push';
import { harnessSpeech } from './harness-speech';

export interface HarnessParts {
  readonly calls: CallsContext | undefined;

  // the in-memory hosts that a check puts mail and texts in, each null while its feature is off
  readonly mail: MemoryMailHost | null;
  readonly phone: FakePhoneProvider | null;
  readonly vault: VaultService | null;
  readonly notebook: NotebookStore;
  readonly apiContext: APIContext;
  readonly runInForceSeed: () => Promise<unknown>;
  readonly runInForce: PlaceContext['runInForce'];
  readonly readToolNames: () => readonly string[];

  // the guest that answers the conversation's loop steps, null when the conversation runs no loop
  readonly loopGuest: ScriptedLoopGuest | null;
}

const signInToolNames: ReadonlySet<string> = new Set([
  'account.sign_in',
  'account.sign_up',
  'account.rotate',
]);

export function registerHarnessOperations(
  link: HarnessLink,
  context: TasksContext,
  parts: HarnessParts,
): void {
  const schemas = buildNixieOperationSchemas();

  link.registerOperation('sendMessage', schemas.sendMessage, async (message) => {
    const [record] = await writeInboxRecords(context, [
      {
        kind: 'owner_message',
        definitions: context.definitions(),
        thread: message.thread,
        erasable: {
          text: message.text,
          spans: [{ start: 0, end: message.text.length, source: 'typed' }],
        },
      },
    ]);

    return record?.sequence ?? null;
  });

  link.registerOperation('createTask', schemas.createTask, (task) =>
    createTask(context, task.brief, task.taskID),
  );

  link.registerOperation('finishTask', schemas.finishTask, async (task) => {
    const [record] = await writeInboxRecords(context, [
      {
        kind: 'owner_message',
        definitions: context.definitions(),
        thread: task.taskID,
        payload: { finish: true },
      },
    ]);

    return record?.sequence ?? null;
  });

  link.registerOperation('addLoopReplies', schemas.addLoopReplies, (request) => {
    invariant(parts.loopGuest !== null, 'this nixie runs the conversation on no loop guest');

    parts.loopGuest.addReplies(request.replies);

    return Promise.resolve(null);
  });

  link.registerOperation('readLoopInputs', schemas.readLoopInputs, () => {
    invariant(parts.loopGuest !== null, 'this nixie runs the conversation on no loop guest');

    const inputs = parts.loopGuest.sent.flatMap((frame) =>
      frame.type === 'request' ? [frame.input] : [],
    );

    return Promise.resolve(inputs);
  });

  link.registerOperation('killLoopGuests', schemas.killLoopGuests, () => {
    invariant(parts.loopGuest !== null, 'this nixie runs the conversation on no loop guest');

    return Promise.resolve(parts.loopGuest.killGuests());
  });

  link.registerOperation('countLoopGuests', schemas.countLoopGuests, () => {
    invariant(parts.loopGuest !== null, 'this nixie runs the conversation on no loop guest');

    return Promise.resolve(parts.loopGuest.countGuests());
  });

  link.registerOperation('controlTask', schemas.controlTask, async (request) => {
    const outcome = await writeTaskControl(context, request);

    return outcome.status === 'controlled' ? outcome.sequence : null;
  });

  registerCallOperations(link, parts.calls);

  link.registerOperation('deliverMail', schemas.deliverMail, (incoming) => {
    if (parts.mail === null) {
      throw new Error('the config sets no mail section, so the test build has no mailbox');
    }

    return parts.mail.deliver(incoming).hostMessageID;
  });

  link.registerOperation('deliverText', schemas.deliverText, (incoming) => {
    if (parts.phone === null) {
      throw new Error('the config sets no phone section, so the test build has no phone');
    }

    return parts.phone.deliver(incoming).messageID;
  });

  // The owner's approval of each pending device.add_package call, which a check cannot give with a
  // passkey: it answers as the host command does, which needs none, and the action queue then runs
  // the install as it runs any approved call. It returns once each package is stored.
  link.registerOperation('approvePackage', schemas.approvePackage, async () => {
    const pending = await readPendingActionProposals(context.log, context.clock.now());

    const installs = pending.filter((proposal) => proposal.tool === 'device.add_package');

    if (installs.length === 0) {
      throw new Error('no call of device.add_package waits for an answer');
    }

    const before = await readDevicePackages(context.log.writer.db);

    for (const install of installs) {
      await runActionProposalAnswer(context, { answer: 'approve', proposalID: install.shortID });
    }

    await waitForCondition(async () => {
      const stored = await readDevicePackages(context.log.writer.db);

      return stored.length >= before.length + installs.length;
    });

    return installs.length;
  });

  // An entry in the vault, which the vault page adds only after a passkey tap. It returns the
  // entry's short ID, which the check's scripted model names.
  link.registerOperation('addVaultEntry', schemas.addVaultEntry, async (entry) => {
    if (parts.vault === null) {
      throw new Error('the config sets no vault section, so the test build has no vault');
    }

    const added = await parts.vault.addEntry({
      label: entry.label,
      origins: [entry.origin],
      username: entry.username,
      password: entry.password,
      group: undefined,
      isAssistantOwned: false,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the harness vault entry was not added');

    return added.account;
  });

  // A card in the vault, which the vault page adds only after a passkey tap. It returns the card's
  // short ID, which the check's scripted model names.
  link.registerOperation('addVaultCard', schemas.addVaultCard, async (card) => {
    if (parts.vault === null) {
      throw new Error('the config sets no vault section, so the test build has no vault');
    }

    const added = await parts.vault.addCard({
      label: card.label,
      secret: { number: card.number, expiry: card.expiry, code: card.code },
      group: undefined,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the harness card was not added');

    return added.account;
  });

  // The owner's approval of each pending account.sign_in, account.sign_up and account.rotate call,
  // which a check cannot give with a passkey: the action queue then runs the call as it runs any
  // approved call.
  link.registerOperation('approveSignIn', schemas.approveSignIn, async () => {
    const pending = await readPendingActionProposals(context.log, context.clock.now());

    const waiting = pending.filter((proposal) => signInToolNames.has(proposal.tool));

    if (waiting.length === 0) {
      throw new Error('no call of an account sign-in, sign-up or rotate waits for an answer');
    }

    for (const proposal of waiting) {
      await runActionProposalAnswer(context, { answer: 'approve', proposalID: proposal.shortID });
    }

    return waiting.length;
  });

  link.registerOperation('approveMcp', schemas.approveMcp, async () => {
    const answers = await runMcpProposalAnswer(parts.apiContext);

    if (answers.refused.length > 0) {
      throw new Error(`an MCP server proposal was refused: ${answers.refused.join(', ')}`);
    }

    if (answers.approved === 0) {
      throw new Error('no MCP server proposal waits for an answer');
    }

    return answers.approved;
  });

  link.registerOperation('forgetNoteBeside', schemas.forgetNoteBeside, async () => {
    const written = await parts.notebook.write(
      { writer: 'conversation', model: 'harness' },
      { title: 'Boiler notes', body: 'The boiler trips after a cold night.' },
    );

    invariant(written.status === 'written', 'the harness note was not written');

    const begun = await parts.notebook.forgetBeside(
      { note: written.shortID },
      { thread: 'harness' },
    );

    invariant(begun.status === 'begun', 'the harness note forget did not begin');

    return null;
  });

  link.registerOperation('approveMandate', schemas.approveMandate, async () => {
    const answers = await runMandateProposalAnswer(context, parts.runInForceSeed);

    if (answers.refused.length > 0) {
      throw new Error(`a mandate proposal was refused: ${answers.refused.join(', ')}`);
    }

    if (answers.approved === 0) {
      throw new Error('no mandate proposal waits for an answer');
    }

    return answers.approved;
  });

  // The owner's trust in one site, which no page adds yet: the entry goes in the directory, or its
  // level rises when the site has one, as the passkey-gated card answer raises it. The next call
  // decides under a snapshot that holds it. It returns the short ID of the entry.
  link.registerOperation('trustPlace', schemas.trustPlace, async (request) => {
    const placeContext = {
      log: context.log,
      definitions: context.definitions,
      runInForce: parts.runInForce,
    };

    const key = { kind: 'site', domain: request.domain, subdomains: false } as const;

    const added = await writePlaceAdded(placeContext, {
      key,
      trust: request.trust,
      name: null,
      addedBy: 'you',
    });

    if (added.status === 'added') {
      return added.shortID;
    }

    invariant(added.fault === 'key_held', `the place was refused: ${JSON.stringify(added)}`);

    const keyText = formatPlaceKey(key);

    const stored = await readPlaces(context.log);

    const held = stored.find((place) => formatPlaceKey(place.key) === keyText);

    invariant(held !== undefined, `the site has no entry to raise: ${request.domain}`);

    const changed = await writePlaceChanged(placeContext, {
      placeID: held.placeID,
      trust: request.trust,
    });

    invariant(changed.status === 'changed', `the place was refused: ${JSON.stringify(changed)}`);

    return held.shortID;
  });

  link.registerOperation('readRegisteredTools', schemas.readRegisteredTools, () => [
    ...parts.readToolNames(),
  ]);

  link.registerOperation('returnProposal', schemas.returnProposal, async (request) => {
    await withWriteTransaction(context.log.writer, (tx) =>
      writeRecordsInTransaction(tx, context.log, [
        {
          kind: proposalsReturnedCodec.kind,
          definitions: context.definitions(),
          thread: request.thread,
          payload: proposalsReturnedCodec.encode({
            proposalID: request.proposalID,
            shortID: request.shortID,
            generation: request.generation,
          }),
        },
      ]),
    );

    return null;
  });

  link.registerOperation('releaseWriterLock', schemas.releaseWriterLock, () => {
    removeLockDescriptor(context.log.writer.dataDir);

    return null;
  });
}

// The harness starts a call as the user and connects it with no device, then plays the provider.
function registerCallOperations(link: HarnessLink, calls: CallsContext | undefined): void {
  const schemas = buildNixieOperationSchemas();

  link.registerOperation('placeHarnessCall', schemas.placeHarnessCall, async () => {
    invariant(calls !== undefined, 'the test build holds no calls');

    const started = await startCall(calls, { carryingSession: 'harness-session' });

    invariant(started.status === 'started', `the call did not start: ${JSON.stringify(started)}`);

    const connected = await connectCall(calls, {
      callID: started.callID,
      session: 'harness-session',
      sdpOffer: 'offer',
      probeCaller: () => Promise.resolve(true),
    });

    invariant(
      connected.status === 'connected',
      `the call did not connect: ${JSON.stringify(connected)}`,
    );

    return started.callID;
  });

  link.registerOperation('ringHarnessCall', schemas.ringHarnessCall, async () => {
    invariant(calls !== undefined, 'the test build holds no calls');

    const ringing = await seedRingingCall(calls);

    return ringing.callID;
  });

  link.registerOperation('subscribeHarnessPush', schemas.subscribeHarnessPush, async () => {
    invariant(calls !== undefined, 'the test build holds no calls');

    await withWriteTransaction(calls.log.writer, (tx) =>
      writePushSubscription(tx, {
        endpoint: 'https://push.nixie.test/send/harness-browser',
        p256dh: 'harness-key',
        auth: 'harness-secret',
        identityID: 'harness-browser',
        nowMs: calls.clock.now(),
      }),
    );

    return null;
  });

  link.registerOperation('readHarnessPushes', schemas.readHarnessPushes, () =>
    (harnessPush?.sent ?? []).map((push) => ({
      sentence: push.notice.sentence,
      link: push.notice.link,
      payload: buildNoticePayload(push.notice),
    })),
  );

  link.registerOperation('emitSpeech', schemas.emitSpeech, (emit) => {
    harnessSpeech?.emit(emit.sessionID, emit.event);

    return null;
  });

  link.registerOperation('readSpeechCalls', schemas.readSpeechCalls, () =>
    structuredClone(harnessSpeech?.calls ?? []),
  );
}

// The writer lock is a flock on the data directory itself, so its descriptor points at the directory.
function removeLockDescriptor(dataDir: string): void {
  const target = realpathSync(dataDir);

  const fd = readdirSync('/proc/self/fd')
    .map(Number)
    .find((candidate) => readDescriptorPath(candidate) === target);

  if (fd === undefined) {
    throw new Error(`no descriptor of this process names ${dataDir}`);
  }

  closeSync(fd);
}

function readDescriptorPath(fd: number): string | null {
  try {
    return readlinkSync(`/proc/self/fd/${fd}`);
  } catch {
    return null;
  }
}
