import { expect } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './start-assistant-test-host.ts';
import type { AssistantTestHostOptions } from './start-assistant-test-host.ts';

// A task is told apart by its prompt.
const SCRIPT: readonly ScriptedReply[] = [
  {
    text: 'Let me write that down.',
    calls: [{ name: 'notebook_write', input: { title: 'Beans', body: 'Plant in March.' } }],
    when: isHome,
  },
  {
    calls: [
      {
        name: 'skills_write',
        input: { name: 'beans', files: [{ path: 'SKILL.md', text: 'Soak them.' }] },
      },
    ],
    when: isHome,
  },
  { text: 'I asked you about the skill.', when: isHome },
  { text: 'The skill is in.', when: isHome },
  { text: 'Forty beans.', when: isTask },
  { text: 'The count came back.', when: isHome },
  { text: 'Forty beans.', when: isHome },
];

// Runs one script through the assistant, and returns what each request held, with IDs and times masked.
export async function runBeanScript(options: AssistantTestHostOptions) {
  const ctx = await startAssistantTestHost(SCRIPT, options);

  const you = ctx.nixie.you;
  const requests = ctx.scripted.requests;

  const posted = await you.act('conversation.post', {
    text: 'Remember to plant the beans in March.',
  });

  await waitFor(() => {
    expect(requests).toHaveLength(3);
  });

  const question = await waitFor(async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'the questions read');

    const [open] = listed.value;

    invariant(open?.description.kind === 'drawn', 'the skill waits for you');

    return { questionID: open.id, seenDescriptionVersion: open.description.version };
  });

  // The turn ends before the answer, so its late result opens a turn of its own.
  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const length = read.kind === 'done' ? read.value.length : 0;

    expect(length).toBe(3);
  });

  await you.act('kernel.answer', { ...question, choice: 'approve' });

  await waitFor(() => {
    expect(requests).toHaveLength(4);
  });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const length = read.kind === 'done' ? read.value.length : 0;

    expect(length).toBeGreaterThanOrEqual(4);
  });

  await you.act('tasks.start', {
    name: 'Beans',
    brief: 'Count the beans',
    tools: ['time_now'],
  });

  await waitFor(() => {
    expect(requests).toHaveLength(6);
  });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const length = read.kind === 'done' ? read.value.length : 0;

    expect(length).toBeGreaterThanOrEqual(6);
  });

  // The forget renews the transcript, whose opening holds the task's delivered report.
  invariant(posted.kind === 'done', 'the first message posted');

  await you.act('conversation.forget', { messageID: posted.value.messageID });
  await you.act('conversation.post', { text: 'What came back?' });

  await waitFor(() => {
    expect(requests).toHaveLength(7);
  });

  return requests.map((request) => ({
    system: maskIDs(request.system),
    tools: request.tools,
    messages: request.messages.map((message) => maskIDs(JSON.stringify(message))),
  }));
}

function isHome(request: ModelRequest): boolean {
  return !isTask(request);
}

function isTask(request: ModelRequest): boolean {
  return request.system.includes('Count the beans');
}

function maskIDs(text: string): string {
  return text
    .replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu, '<uuid>')
    .replaceAll(/id=\\?"[0-9a-z]+\\?"/gu, 'id="x"')
    .replaceAll(/<\/system-message id=\\"[^"]+\\">/gu, '</system-message>')
    .replaceAll(/[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}/gu, '<time>')
    .replaceAll(/\\"(?:noteID|skillID|id)\\":\\"[^"]+\\"/gu, '"id":"x"');
}
