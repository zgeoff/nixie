import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http, passthrough } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildActivity } from '../conversation/build-activity';
import { server } from '../mocks/server';
import { store } from '../mocks/store';
import { buildMockLogRecord } from '../test-utils/build-mock-log-record';
import { buildMockStepActivity } from '../test-utils/build-mock-step-activity';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { StepGroup } from './step-group';

test('it shows a step with three web fetches as one collapsed line naming the tool and its targets', () => {
  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            input: { url: 'https://www.theverge.com/' },
            outcome: 'result',
            tool: 'web.fetch',
          },
          {
            callID: 'b',
            input: { url: 'https://arstechnica.com/' },
            outcome: 'result',
            tool: 'web.fetch',
          },
          {
            callID: 'c',
            input: { url: 'https://news.ycombinator.com/' },
            outcome: 'result',
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  const summary = rendered.getByText(
    'conversation · web fetch: theverge.com, arstechnica.com, news.ycombinator.com',
  );

  expect(rendered.getAllByRole('listitem')).toHaveLength(1);
  expect(summary).toBeVisible();
  expect(summary.parentElement).not.toHaveAttribute('open');
  expect(rendered.getByText('Step')).not.toBeVisible();
});

test('it shows each call with its input and result once its section opens', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { status: 200, text: 'Example Domain' } },
            input: { url: 'https://example.com/' },
            outcome: 'result',
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText('conversation · web fetch: example.com'));
  await user.click(rendered.getByText('Tools 1'));

  const call = rendered.getByRole('region', { name: 'web.fetch' });

  expect(call).toBeVisible();
  expect(call).toHaveTextContent('"url": "https://example.com/"');
  expect(call).toHaveTextContent('Result (result)');
  expect(call).toHaveTextContent('"text": "Example Domain"');
});

test("it shows the worker.run call of an earlier release's worker run as a call, with no worker line", async () => {
  const user = userEvent.setup();

  const step = buildActivity([
    buildMockLogRecord({
      kind: 'task.step_started',
      sequence: 1,
      task: { stepKey: 'step-1', taskID: 'conversation' },
    }),
    buildMockLogRecord({
      kind: 'tool_called',
      sequence: 2,
      toolCall: { callID: 'call-1', input: { question: 'Which seeds came?' }, tool: 'worker.run' },
    }),
    buildMockLogRecord({
      kind: 'worker.run_started',
      sequence: 3,
      worker: {
        phase: 'started',
        workerRunID: 'w1',
        shortID: 'w7k2m9qa4x',
        callID: 'call-1',
        model: 'test-model',
        tools: [],
        limits: { minutes: 5, turns: 8, tokens: 100_000, dollars: 0.5 },
        isTaskLimit: false,
      },
    }),
    buildMockLogRecord({
      kind: 'worker.turn_ended',
      sequence: 4,
      worker: {
        phase: 'turn',
        workerRunID: 'w1',
        callID: 'call-1',
        turn: 1,
        tokens: 120,
        dollars: 0.01,
        text: 'The peas came.',
      },
    }),
    buildMockLogRecord({
      kind: 'worker.gateway_charged',
      sequence: 5,
    }),
    buildMockLogRecord({
      kind: 'worker.run_ended',
      sequence: 6,
      worker: {
        phase: 'ended',
        workerRunID: 'w1',
        callID: 'call-1',
        outcome: 'answered',
        used: { minutes: 1, turns: 1, tokens: 120, dollars: 0.01 },
      },
    }),
    buildMockLogRecord({
      kind: 'tool_result',
      sequence: 7,
      toolCall: {
        callID: 'call-1',
        content: { result: { answer: 'The peas came.' } },
        outcome: 'result',
      },
    }),
  ]).find((item) => item.kind === 'step');

  invariant(step?.kind === 'step', 'the records make one step');

  const rendered = render(<StepGroup step={step} />);
  const summary = rendered.container.querySelector('summary');

  invariant(summary, 'the step has a summary');

  await user.click(summary);
  await user.click(rendered.getByText('Tools 1'));

  expect(rendered.getByRole('region', { name: 'worker.run' })).toHaveTextContent(
    '"answer": "The peas came."',
  );

  expect(rendered.queryByRole('region', { name: /^Worker /u })).toBeNull();
});

test('it shows a cut result with a control that loads the whole value in its place', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const result = await store.records.create({
    kind: 'tool_result',
    thread: 'k3vq8m2xpa',
    toolCall: {
      callID: 'a',
      content: { result: { text: 'the whole text of the page' } },
      outcome: 'result',
    },
  });

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { text: 'the cut start of the page' } },
            input: { url: 'https://example.com/' },
            isContentCut: true,
            outcome: 'result',
            result: { kind: 'tool_result', sequence: result.sequence, thread: 'k3vq8m2xpa' },
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));

  expect(rendered.getByRole('region', { name: 'web.fetch' })).not.toHaveTextContent(
    'THE LAST WORDS',
  );

  await user.click(rendered.getByRole('button', { name: 'Load the whole value' }));

  await waitFor(() => {
    expect(rendered.getByRole('region', { name: 'web.fetch' })).toHaveTextContent(
      'the whole text of the page',
    );
  });
});

test('it keeps the cut value and offers a retry when the whole value cannot load', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { text: 'cut start' } },
            input: { url: 'https://example.com/' },
            isContentCut: true,
            outcome: 'result',
            result: { kind: 'tool_result', sequence: 9999, thread: 'k3vq8m2xpa' },
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));
  await user.click(rendered.getByRole('button', { name: 'Load the whole value' }));

  const failure = await rendered.findByRole('alert');

  expect(failure).toHaveTextContent('The whole value did not load.');
  expect(rendered.getByRole('region', { name: 'web.fetch' })).toHaveTextContent('cut start');
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('it shows an error with hidden as one JSON object with the message before hidden', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: {
              message: 'the session ended while the search ran, so it returns no hits',
              hidden: { costUSD: 0.012 },
            },
            input: { query: 'tide tables' },
            outcome: 'error',
            tool: 'web.search',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));

  const call = rendered.getByRole('region', { name: 'web.search' });

  expect(call).toHaveTextContent(
    '{ "message": "the session ended while the search ran, so it returns no hits", "hidden": { "costUSD": 0.012 } }',
  );
});

test('it names the task, the step and its events once the step section opens', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        records: [
          buildMockLogRecord({ kind: 'task.step_started' }),
          buildMockLogRecord({ kind: 'memory.recalled' }),
          buildMockLogRecord({ kind: 'model.turn_ended' }),
          buildMockLogRecord({ kind: 'task.step_committed' }),
        ],
        stepKey: 'conversation:146',
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText('conversation · no tools'));
  await user.click(rendered.getByText('Step'));

  expect(
    rendered.getByText(
      'task conversation · step conversation:146 · events: started, memory.recalled, turn_ended, committed',
    ),
  ).toBeVisible();
});

test('it shows the error of a failed step once its section opens', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        error: 'the conversation guest exited before it ended its turn',
        status: 'failed',
        stepKey: 'conversation:4',
        taskID: 'conversation',
      })}
    />,
  );

  const error = rendered.getByText('the conversation guest exited before it ended its turn');

  await user.click(
    rendered.getByText(
      'conversation · failed: the conversation guest exited before it ended its turn · no tools',
    ),
  );

  await user.click(rendered.getByText('Error'));

  expect(error).toBeVisible();
});

test('it shows the cause of a failed step above its error once its section opens', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        cause: 'ChatGPT login needed: the operator runs model-gateway chatgpt-login',
        error: 'the conversation turn failed: no login',
        status: 'failed',
        stepKey: 'task-a:2',
        taskID: 'task-a',
      })}
    />,
  );

  await user.click(rendered.getByText(/^task-a · failed: ChatGPT login needed/u));
  await user.click(rendered.getByText('Error'));

  expect(
    rendered.getByText('ChatGPT login needed: the operator runs model-gateway chatgpt-login'),
  ).toBeVisible();
});

test('it keeps the toggles of a long input and a long result each with its own text', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { text: `result start ${'x'.repeat(2000)}` } },
            input: { url: `https://example.com/input-start-${'a'.repeat(1000)}` },
            outcome: 'result',
            tool: 'web.fetch',
          },
        ],
      })}
    />,
  );

  await user.click(rendered.getByText(/^task · web fetch: example\.com/u));
  await user.click(rendered.getByText('Tools 1'));

  const inputBox = rendered.getByRole('button', {
    name: /^Show all 1,0\d\d characters$/u,
  }).parentElement;

  const resultBox = rendered.getByRole('button', {
    name: /^Show all 2,0\d\d characters$/u,
  }).parentElement;

  expect(inputBox).toHaveTextContent('input-start');
  expect(inputBox).not.toHaveTextContent('result start');
  expect(resultBox).toHaveTextContent('result start');
  expect(resultBox).not.toHaveTextContent('input-start');
});

test('it shows a turn with 5 memories as one line, and each memory with its score and one line of its text', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await Promise.all([
    store.memoryVersions.create({ itemID: 'item-1', text: 'Stub memory one', version: 1 }),
    store.memoryVersions.create({ itemID: 'item-2', text: 'Stub memory two', version: 3 }),
    store.memoryVersions.create({ itemID: 'item-3', text: 'Stub three\nline two', version: 1 }),
    store.memoryVersions.create({ itemID: 'item-4', text: 'Stub memory four', version: 2 }),
    store.memoryVersions.create({ itemID: 'item-5', status: 'shredded', version: 1 }),
  ]);

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        durationMs: 12_300,
        memories: [
          { itemID: 'item-1', score: 0.61, version: 1 },
          { itemID: 'item-2', score: 0.5, version: 3 },
          { itemID: 'item-3', score: 0.42, version: 1 },
          { itemID: 'item-4', score: 0.3, version: 2 },
          { itemID: 'item-5', score: 0.25, version: 1 },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText('conversation · 5 memories · no tools · 12.3s'));
  await user.click(rendered.getByText('Memories 5'));

  const memories = rendered.getByRole('group', { name: 'Memories 5' });

  await within(memories).findByText('item-1 0.61 Stub memory one');

  expect(
    within(memories)
      .getAllByRole('group')
      .map((row) => row.querySelector('summary')?.textContent),
  ).toStrictEqual([
    'item-1  0.61  Stub memory one',
    'item-2  0.50  Stub memory two',
    'item-3  0.42  Stub three…',
    'item-4  0.30  Stub memory four',
    'item-5  0.25  (forgotten)',
  ]);
});

test('it shows the context against its window in the collapsed line, and each compaction in the Context section', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        compactions: [{ preTokens: 391_000, sequence: 24, trigger: 'manual' }],
        context: { size: 41_000, window: 400_000 },
        durationMs: 12_300,
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText('conversation · no tools · 41k / 400k · 12.3s'));
  await user.click(rendered.getByText('Context'));

  expect(rendered.getByRole('group', { name: 'Context' })).toHaveTextContent(
    '41k / 400k tokens · 10% at the last model callcompacted (manual) · 391k tokens before',
  );
});

test('it marks a compaction under the collapsed line with its tokens before and after', () => {
  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        compactions: [{ postTokens: 42_000, preTokens: 384_000, sequence: 20, trigger: 'auto' }],
        context: { size: 43_500, window: 400_000 },
        taskID: 'conversation',
      })}
    />,
  );

  const marker = rendered.getByRole('note', { name: 'compaction' });

  expect(marker).toBeVisible();
  expect(marker).toHaveTextContent('compacted (auto) · 384k → 42k tokens');
  expect(rendered.queryByText('▸')).toBeNull();
});

test('it marks a summary under the collapsed line as the same closed rule as a compaction', () => {
  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        compactions: [{ postTokens: 40_000, preTokens: 380_000, sequence: 30, trigger: 'auto' }],
        summaries: [
          {
            contextSize: 170_000,
            sequence: 31,
            summaryTokens: 1500,
            text: 'Open threads: the bike fitting on Thursday.',
            trigger: 'threshold',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  const compaction = rendered.getByRole('note', { name: 'compaction' });
  const line = rendered.getByText('summarized (threshold) · 170k → 1.5k tokens');

  expect(line).toBeVisible();
  expect(line.closest('summary')).toHaveClass(...compaction.classList);
  expect(rendered.getByText('Open threads: the bike fitting on Thursday.')).not.toBeVisible();
});

test('it opens one section of a step and leaves the others closed', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [{ callID: 'a', input: { url: 'https://example.com/' }, tool: 'web.fetch' }],
        error: 'the model profile is unreachable',
        memories: [],
        status: 'failed',
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · failed/u));
  await user.click(rendered.getByText('Tools 1'));

  expect(rendered.getByRole('group', { name: 'Tools 1' })).toHaveAttribute('open');
  expect(rendered.getByRole('group', { name: 'Step' })).not.toHaveAttribute('open');
  expect(rendered.getByRole('group', { name: 'Memories 0' })).not.toHaveAttribute('open');
  expect(rendered.getByRole('group', { name: 'Error' })).not.toHaveAttribute('open');
});

test('it closes one section of a step and leaves another open', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [{ callID: 'a', input: { url: 'https://example.com/' }, tool: 'web.fetch' }],
        memories: [],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · 0 memories/u));
  await user.click(rendered.getByText('Step'));
  await user.click(rendered.getByText('Memories 0'));
  await user.click(rendered.getByText('Step'));

  expect(rendered.getByRole('group', { name: 'Step' })).not.toHaveAttribute('open');
  expect(rendered.getByRole('group', { name: 'Memories 0' })).toHaveAttribute('open');
  expect(rendered.getByRole('group', { name: 'Tools 1' })).not.toHaveAttribute('open');
});

test('it shows a removed tool record as removed, with its result line and no input or content', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            isRemoved: true,
            outcome: 'result',
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText('conversation · web fetch'));
  await user.click(rendered.getByText('Tools 1'));

  const call = rendered.getByRole('region', { name: 'web.fetch' });

  expect(call.textContent).toBe('web.fetch — removedResult (result)');
});

test('it shows a tool record that fails to decrypt with its name, no input and no result', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [{ callID: 'a', tool: 'web.fetch' }],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));

  const call = rendered.getByRole('region', { name: 'web.fetch' });

  expect(call.textContent).toBe('web.fetchInputnoneResult (waiting)none');
});

test('it shows the forget control under the result of a conversation tool call, and none under the result of a task', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { status: 200 } },
            input: { url: 'https://example.com/' },
            outcome: 'result',
            result: { kind: 'tool_result', sequence: 5, thread: 'conversation' },
            tool: 'web.fetch',
          },
          {
            callID: 'b',
            content: { result: { status: 200 } },
            input: { url: 'https://example.org/' },
            outcome: 'result',
            result: { kind: 'tool_result', sequence: 9, thread: 'task-4k7m2x9q1a' },
            tool: 'web_search',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 2'));

  const conversationCall = within(rendered.getByRole('region', { name: 'web.fetch' }));
  const taskCall = within(rendered.getByRole('region', { name: 'web_search' }));

  expect(conversationCall.getByRole('button', { name: 'Forget this result' })).toBeVisible();
  expect(taskCall.queryByRole('button')).toBeNull();
});

test('it shows the key backup state after the forget of a tool result, in place of its text', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'tool_result',
    thread: 'conversation',
    toolCall: { callID: 'a', content: { result: { status: 200 } }, outcome: 'result' },
  });

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { status: 200 } },
            input: { url: 'https://example.com/' },
            outcome: 'result',
            result: { kind: 'tool_result', sequence: stored.sequence, thread: 'conversation' },
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));
  await user.click(rendered.getByRole('button', { name: 'Forget this result' }));

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await user.click(confirm);

  const line = await rendered.findByText(/^Key backups: off\./u);

  const call = rendered.getByRole('region', { name: 'web.fetch' });

  expect(line).toHaveTextContent(
    'Key backups: off. nixie stages no backup, so a backup copied before the forget still holds the record.',
  );

  expect(call.textContent).toBe(
    'web.fetch — removedResult (result)Key backups: off. nixie stages no backup, so a backup copied before the forget still holds the record.',
  );
});

test('it keeps the forget confirmation and retries with the same action ID when the record turns removed before the forget fails', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'tool_result',
    thread: 'conversation',
    toolCall: { callID: 'a', content: { result: { status: 200 } }, outcome: 'result' },
  });

  const result = { kind: 'tool_result', sequence: stored.sequence, thread: 'conversation' };
  const sent: unknown[] = [];
  const gate = Promise.withResolvers<void>();
  let isFirst = true;

  server.use(
    http.post('*/rpc/conversation/forget', async (call) => {
      const body: unknown = await call.request.clone().json();

      sent.push(body);

      if (!isFirst) {
        return passthrough();
      }

      isFirst = false;

      await gate.promise;

      return HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
    }),
  );

  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        calls: [
          {
            callID: 'a',
            content: { result: { status: 200 } },
            input: { url: 'https://example.com/' },
            outcome: 'result',
            result,
            tool: 'web.fetch',
          },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  await user.click(rendered.getByText(/^conversation · /u));
  await user.click(rendered.getByText('Tools 1'));
  await user.click(rendered.getByRole('button', { name: 'Forget this result' }));

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await user.click(confirm);

  await waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  rendered.rerender(
    <StepGroup
      step={buildMockStepActivity({
        calls: [{ callID: 'a', isRemoved: true, outcome: 'result', result, tool: 'web.fetch' }],
        taskID: 'conversation',
      })}
    />,
  );

  expect(rendered.getByRole('heading', { name: 'web.fetch — removed' })).toBeVisible();
  expect(rendered.getByRole('group', { name: 'Forget this tool result' })).toBeVisible();

  gate.resolve();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The forget did not finish. Try again.');

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(sent).toHaveLength(2);
  });

  const forgetBody = z.object({ json: z.object({ clientActionID: z.string() }) });
  const bodies = z.array(forgetBody).parse(sent);
  const ids = bodies.map((body) => body.json.clientActionID);

  expect(ids[0]).toBe(ids[1]);
});

test('it leaves the step header off a later segment of a split step', async () => {
  const rendered = render(
    <StepGroup step={buildMockStepActivity({ isContinued: true, taskID: 'conversation' })} />,
  );

  await userEvent.click(rendered.getByText('no tools'));

  expect(rendered.queryByText('Step')).toBeNull();
});

test('it shows a notice for each place that a turn narrowed', () => {
  const rendered = render(
    <StepGroup
      step={buildMockStepActivity({
        placeNarrowings: [
          { place: 'tickets.example.com', trust: 'read', isRemoved: false },
          { place: 'sam@example.org', isRemoved: true },
        ],
        taskID: 'conversation',
      })}
    />,
  );

  expect(
    rendered.getAllByRole('region', { name: 'place narrowed' }).map((notice) => notice.textContent),
  ).toStrictEqual(['Lowered tickets.example.com to read', 'Removed sam@example.org']);
});
