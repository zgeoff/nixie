import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { buildMarket } from '@heynixie/kernel/test-utils';
import { createScriptProcess } from '@heynixie/script-process';
import { readScriptGuest } from '@heynixie/script-process/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { writeTestNote } from '../../notebook/test-utils/write-test-note.ts';
import type { TestNote } from '../../notebook/test-utils/write-test-note.ts';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import type { PickedSurfaces } from '../../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { readInstalledStore } from '../../test-utils/read-installed-store.ts';
import { setupProcessSandboxes } from '../../test-utils/setup-process-sandboxes.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { createPostOffice } from './create-post-office.ts';

// Every journey copies this installation. Building it inside the first scenario makes one test
// pay for both installation and the first model request, in whichever order the files run.
await readInstalledStore();

// The standard distribution on a model that answers from the script, with the program that replays
// scripts in a process sandbox, a service that answers when the test says, and a market that brings
// operations while nixie runs. It stops when the test ends.
export async function startScriptJourney(
  replies: readonly ScriptedReply[],
  surfaces?: PickedSurfaces,
) {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-script-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const runtime = setupProcessSandboxes();

  const guestScript = await readScriptGuest();

  const scripted = buildScriptedProvider(replies);
  const clock = buildJourneyClock(Date.parse('2027-01-04T00:00:00Z'));
  const office = createPostOffice();
  const place = { zone: 'Australia/Sydney' };

  const start = async (): Promise<NixieHost> => {
    const started = await startTestNixie({
      config: { ...store, homeZone: place.zone },
      deps: {
        clock,
        ids: systemIDs,
        log: throwHookFailure,
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
        scripts: {
          runtime,
          process: createScriptProcess({ image: 'guest:1', guestScript, clock: systemClock }),
        },
      },
      ...(surfaces === undefined ? {} : { surfaces }),
      add: () => ({
        features: [office.buildFeature(), { ...buildMarket(), usableBy: ['conversation'] }],
        rows: {
          'post.send': ['conversation', 'tasks'],
          'market.open': ['you'],
          'market.close': ['you'],
        },
      }),
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    return started.nixie;
  };

  const current = { nixie: await start() };

  stack.defer(async () => {
    await current.nixie.stop({ graceMs: 0 });
  });

  const act = async (operation: string, input: unknown) => {
    const became = await current.nixie.you.actByName(operation, input);

    invariant(became.kind === 'done', `${operation} ended ${JSON.stringify(became)}`);

    return became.value;
  };

  const listQuestions = async () => {
    const open = await current.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

    return open.value;
  };

  return {
    act,
    clock,
    script: scripted.push,

    // Picks a reply of the script for the task of this name alone.
    isFor: (name: string) => (request: ModelRequest) =>
      request.system.includes(`You are "${name}", a task`),

    // Uploads a picture and shows it to the assistant. The model reads its short ID.
    postPicture: async () => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');
      const made = await act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

      const fileID = z.object({ file: z.string() }).parse(made).file;

      await current.nixie.files.writeUpload(fileID, { name: 'beans.png', bytes });

      await act('conversation.post', { text: 'Look.', files: [fileID] });

      const shortID = await current.nixie.host.shortIDs.readShortID({
        type: 'files.file',
        id: fileID,
      });

      return { fileID, shortID: String(shortID) };
    },
    readNotes: async (query: string) => {
      const found = await current.nixie.you.act('notebook.find', { query });

      invariant(found.kind === 'done', `the search ended ${found.kind}`);

      return found.value.notes;
    },
    writeNote: async (note: TestNote) => {
      const written = await writeTestNote(current.nixie, note);

      invariant(written.kind === 'done', `the note write ended ${written.kind}`);
    },
    readTaskNames: async () => {
      const listed = await current.nixie.you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

      return listed.value.tasks.map((task) => task.name);
    },
    office,
    listQuestions,
    listTasks: async () => {
      const read = await current.nixie.you.act('tasks.list', {});

      invariant(read.kind === 'done', `the tasks read ended ${read.kind}`);

      return read.value.tasks;
    },

    // Waits until the conversation shows this reply, so its turn is over.
    waitForReply: (text: string) =>
      waitFor(async () => {
        const read = await current.nixie.you.act('conversation.read', {});

        invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);

        const isShown = read.value.some(
          (message) => message.state === 'present' && message.text === text,
        );

        invariant(isShown, `the conversation does not show: ${text}`);
      }),

    // What became of the one script.
    readScript: async () => {
      const read = await current.nixie.you.act('kernel.activity', {});

      invariant(read.kind === 'done', `the activity read ended ${read.kind}`);

      const script = read.value.records
        .flatMap((record) => (record.sources === 'untraced' ? [] : record.sources))
        .find((source) => source.type === 'scripts.script');

      return act('scripts.result', { scriptID: script?.id });
    },

    // The sends that wait in the queue for the conversation, or for the task when one is given, named
    // as the conversation's page names them.
    readQueuedSends: async (taskID?: string) => {
      const read = await current.nixie.you.act('kernel.activity', {
        about:
          taskID === undefined
            ? { type: 'threads.thread', id: 'conversation' }
            : { type: 'tasks.task', id: taskID },
        state: 'open',
      });

      invariant(read.kind === 'done', `the activity read ended ${read.kind}`);

      return read.value.records.flatMap((record) =>
        record.sends.filter((send) => send.state === 'queued').map((send) => send.sendID),
      );
    },

    // The assistant's last action of this operation.
    readActionID: async (operation: string) => {
      const read = await current.nixie.you.act('kernel.activity', { newestFirst: true });

      invariant(read.kind === 'done', `the activity read ended ${read.kind}`);

      const found = read.value.records.find((record) => record.operation === operation);

      invariant(found !== undefined, `nixie did no ${operation}`);

      return found.id;
    },

    // Asks you before the assistant does this, lets it, or refuses it.
    writeRule: (ruling: 'ask' | 'allow' | 'deny', operation: string) =>
      act('rules.change', {
        kind: 'write',
        body: { name: `${ruling} ${operation}`, ruling, effects: [operation] },
      }),

    // Answers the oldest open question, with what the user changed on its card first.
    answer: async (
      choice: 'approve' | 'reject',
      edits: readonly { readonly path: readonly string[]; readonly value: number }[] = [],
    ) => {
      const [question] = await waitFor(async () => {
        const open = await listQuestions();

        invariant(open.length > 0, 'no question is open yet');

        return open;
      });

      invariant(question?.description.kind === 'drawn', 'the question has its words');

      return act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
        ...(edits.length === 0 ? {} : { edits }),
      });
    },

    // Stops nixie and starts it again on the same store, in another zone when one is given.
    restart: async (zone: string = place.zone) => {
      await current.nixie.stop({ graceMs: 0 });

      place.zone = zone;

      current.nixie = await start();
    },

    // The surfaces' tools in the last request. The agent adds its own way to end a turn.
    readTools: () =>
      (scripted.requests.at(-1)?.tools ?? []).filter((tool) => tool.name !== 'turn_end_silently'),

    // Every result in this request, the last one when left out, in order.
    readResults: (count: number = scripted.requests.length) =>
      (scripted.requests[count - 1]?.messages ?? []).flatMap((message) =>
        message.role === 'result' ? [message.text] : [],
      ),

    // The pictures in the last message of the model's last request.
    readLastPictures: () => {
      const last = scripted.requests.at(-1)?.messages.at(-1);

      return last !== undefined && 'pictures' in last ? (last.pictures ?? []) : [];
    },

    // Waits until the model has read this many requests, and gives the last result in the last one.
    waitForResult: (count: number) =>
      waitFor(() => {
        const results = (scripted.requests[count - 1]?.messages ?? []).flatMap((message) =>
          message.role === 'result' ? [message.text] : [],
        );

        const last = results.at(-1);

        invariant(last !== undefined, 'the model has read no result yet');

        return last;
      }),

    // Waits until the model has read this many requests, and gives the words of the last one after
    // the system prompt.
    waitForRequest: (count: number) =>
      waitFor(() => {
        invariant(scripted.requests.length >= count, 'the model has not been asked yet');

        return renderRequest(scripted.requests[count - 1]);
      }),
  };
}

function renderRequest(request: ModelRequest | undefined): string {
  return JSON.stringify(request?.messages ?? []);
}
