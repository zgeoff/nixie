import { expect, test } from 'bun:test';
import { buildToolRegistry, buildToolTextValues } from '@heynixie/tools/registry';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildTurnSilence } from '../utils/build-turn-silence';
import { buildSilentEndTool } from './build-silent-end-tool';

test('it ends a turn that a timer woke, and tells the model to write nothing more', async () => {
  const tool = buildSilentEndTool({ ownerName: 'Robin' });
  const silence = buildTurnSilence([{ kind: 'timer.fired', thread: 'conversation', payload: {} }]);

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'turn.end_silently', input: {} }),
    buildMockToolContext({
      run: {
        session: { key: 'c41d5e6f', invalidatedThrough: 0, endSilently: silence.end },
      },
    }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    endsTurn: true,
    result: {
      note: 'This turn ends with nothing sent. Write no more text.',
    },
  });
});

test("it refuses to end a turn that holds the owner's message, and tells the model to reply", async () => {
  const tool = buildSilentEndTool({ ownerName: 'Robin' });

  const silence = buildTurnSilence([
    { kind: 'owner_message', thread: 'conversation', payload: {} },
  ]);

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'turn.end_silently', input: {} }),
    buildMockToolContext({
      run: {
        session: { key: 'c41d5e6f', invalidatedThrough: 0, endSilently: silence.end },
      },
    }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'this turn has a message from Robin, so reply',
  });
});

test.each([
  ['your human', 'your human'],
  ['Robin', 'Robin'],
])('it names the owner %s in its description', (ownerName, expected) => {
  const registry = buildToolRegistry(
    [buildSilentEndTool({ ownerName })],
    buildToolTextValues(ownerName),
  );

  const description = registry.findTool('turn.end_silently')?.definition.description;

  expect(description).toInclude(`no reply to ${expected} and no task message`);
});

test('it refuses a call that comes from no model turn', async () => {
  const tool = buildSilentEndTool({ ownerName: 'Robin' });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'turn.end_silently', input: {} }),
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'only a model turn can end silently',
  });
});
