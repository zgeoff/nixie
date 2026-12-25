import { expect } from 'bun:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import type { IDSource } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { signInDevice, startAssistantTestHost } from '@heynixie/nixie/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { parseV2Recording } from '../recording/parse-v2-recording.ts';
import { TASK_NAME } from './constants.ts';

interface ScriptedRequest {
  readonly system: string;
}

interface Picture {
  readonly name: string;

  // the bytes in base64
  readonly data: string;
}

interface RecordedStep {
  readonly name: string;
  readonly firstRequest: number;
}

// The conversation between two steps, for a later test to carry on from.
export interface PausedConversation {
  readonly storeBytes: Uint8Array;
  readonly ids: IDSource;
  readonly sessionID: string;
  readonly firstMessageID: string;
  readonly steps: readonly RecordedStep[];
  readonly requests: readonly unknown[];
}

type Cleanup = () => void | Promise<void>;

// A fresh install, on files and outside a test, or a store in memory where an earlier host paused.
type ScriptStart =
  | { readonly kind: 'fresh'; readonly addCleanup: (cleanup: Cleanup) => void }
  | { readonly kind: 'paused'; readonly paused: PausedConversation };

// Starts v2's standard distribution with the helpers that the script's steps share.
export async function startScriptHost(start: ScriptStart) {
  const paused = start.kind === 'paused' ? start.paused : null;
  const fake = createFakeCodeRuntime(runFakeLines);
  const ids = paused?.ids ?? createTestIDs();

  const testHost = await startAssistantTestHost([], {
    startAtMs: Date.parse('2027-05-08T07:00:00Z'),
    isClockStill: true,
    ids,
    ...(start.kind === 'fresh'
      ? { addCleanup: start.addCleanup }
      : { storeBytes: start.paused.storeBytes }),
    homeZone: 'Australia/Sydney',
    codeRunner: { runtime: fake.runtime, image: 'code-test' },
  });

  const sessionID = paused === null ? await readLaptopSession(testHost.nixie) : paused.sessionID;

  // The user writes from a device they signed in on, which each message names.
  const you = testHost.nixie.youOn(sessionID);
  const steps: RecordedStep[] = [...(paused?.steps ?? [])];
  const readRequests = () => [...(paused?.requests ?? []), ...testHost.scripted.requests];

  const startStep = (name: string) => {
    steps.push({ name, firstRequest: readRequests().length });
  };

  // The text of each reply the model stand-in has picked, which is the first whose check accepts
  // the request. A store read runs on the thread that the host's own work waits for, so each wait
  // below reads the store only once the reply it waits on is picked.
  const picked = new Set<string>();

  const addReplies = (
    accepts: (request: ScriptedRequest) => boolean,
    replies: readonly ScriptedReply[],
  ) => {
    for (const reply of replies) {
      testHost.scripted.push({
        ...reply,
        when: (request: ScriptedRequest) => {
          const isAccepted = accepts(request);

          if (isAccepted && reply.text !== undefined) {
            picked.add(reply.text);
          }

          return isAccepted;
        },
      });
    }
  };

  const addConversationReplies = (...replies: readonly ScriptedReply[]) => {
    addReplies((request) => !request.system.includes(TASK_NAME), replies);
  };

  const addTaskReplies = (...replies: readonly ScriptedReply[]) => {
    addReplies((request) => request.system.includes(TASK_NAME), replies);
  };

  // Background work draws short IDs in an order that differs between machines, so a remember
  // that cites the message just posted reads its short ID from the request, then answers.
  const addCitingRemember = (input: Readonly<Record<string, string>>, posted: string) => {
    const opened = Promise.withResolvers<void>();
    let cited = '';

    testHost.scripted.push({
      when: (request: ScriptedRequest) => !request.system.includes(TASK_NAME),
      gate: opened.promise,
      get toolUses() {
        return [{ name: 'memory_remember', input: { ...input, sourceIDs: [cited] } }];
      },
    });

    return async () => {
      await waitFor(() => {
        const shown = testHost.scripted.requests
          .flatMap((request) => request.messages)
          .flatMap((message) => (message.role === 'user' ? [message.text] : []))
          .flatMap((text) => text.split('<owner-message '))
          .findLast((element) => element.includes(`>\n${posted}\n`));

        cited = /^id="(?<id>\w+)"/u.exec(shown ?? '')?.groups?.['id'] ?? '';

        expect(cited).not.toBe('');
      });

      opened.resolve();
    };
  };

  const waitForReply = async (text: string) => {
    await waitFor(async () => {
      expect([...picked]).toContain(text);

      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      expect(
        read.value.some((message) => message.state === 'present' && message.text === text),
      ).toBeTrue();
    });
  };

  const upload = async (picture: Picture) => {
    const bytes = Buffer.from(picture.data, 'base64');

    const made = await you.act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

    invariant(made.kind === 'done', `the upload ended ${made.kind}`);

    await testHost.nixie.files.writeUpload(made.value.file, { name: picture.name, bytes });

    return made.value.file;
  };

  const post = async (text: string, files: string[] = []) => {
    const posted = await you.act('conversation.post', { text, files });

    invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

    return posted.value.messageID;
  };

  // The open question about the action, which its description names.
  const readQuestion = async (action: string) => {
    const questions = await you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    const question = questions.value.find((open) =>
      JSON.stringify(open.description).includes(action),
    );

    invariant(question?.description.kind === 'drawn', `a question about ${action} is open`);

    return { id: question.id, version: question.description.version };
  };

  const approveQuestion = async (action: string) => {
    const question = await readQuestion(action);

    const answered = await you.act('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.version,
    });

    invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  };

  const putOffQuestion = async (action: string, untilMs: number) => {
    const question = await readQuestion(action);

    const answered = await you.act('kernel.answer', {
      questionID: question.id,
      choice: 'later',
      seenDescriptionVersion: question.version,
      laterUntilMs: untilMs,
    });

    invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  };

  return {
    testHost,
    you,
    startStep,
    addConversationReplies,
    addTaskReplies,
    addCitingRemember,
    waitForReply,
    upload,
    post,
    approveQuestion,
    putOffQuestion,
    readTranscript: () => parseV2Recording({ steps, requests: readRequests() }),
    pause: async (firstMessageID: string): Promise<PausedConversation> => {
      const stopped = await testHost.nixie.stop({ graceMs: 5000 });

      // Work cut off here would run again on the next host, and could send the model more.
      invariant(
        stopped.abandoned.length === 0 && stopped.errors.length === 0,
        'the pause cut work off, or left the store open',
      );

      const dataPath = join(testHost.folder, 'nixie.db');

      // A write-ahead log left beside the data file holds commits the copied file would miss.
      invariant(!existsSync(`${dataPath}-wal`), 'the stop left a write-ahead log');

      const storeBytes = await readFile(dataPath);

      return { storeBytes, ids, sessionID, firstMessageID, steps, requests: readRequests() };
    },
  };
}

type Nixie = Awaited<ReturnType<typeof startAssistantTestHost>>['nixie'];

async function readLaptopSession(nixie: Nixie): Promise<string> {
  const laptop = await signInDevice(nixie, 'laptop');

  return laptop.sessionID;
}
