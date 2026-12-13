import { expect, test } from 'bun:test';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildModelListTool } from './build-model-list-tool';

function setupTest() {
  return {
    runList: (tool: ToolDefinition, purpose: string, tools: string[]) =>
      tool.run(
        buildMockToolCall({ tool: 'model.list', input: { for: purpose } }),
        buildMockToolContext({ run: { tools } }),
      ),
  };
}

test.each(['task.start', 'task.define'])(
  'it lists only names and descriptions for %s',
  async (tool) => {
    const ctx = setupTest();

    const list = buildModelListTool(
      [{ name: 'swift', profile: 'internal', description: 'Quick summaries', missing: [] }],
      null,
    );

    const tasks = await ctx.runList(list, 'task', [tool]);
    const unavailable = await ctx.runList(list, 'task', ['image.draw']);

    expect(unavailable).toStrictEqual({ status: 'ok', result: { models: [] } });

    expect(tasks).toStrictEqual({
      status: 'ok',
      result: { models: [{ name: 'swift', description: 'Quick summaries' }] },
    });
  },
);

test('it lists image profiles with their model and default, leaving out deployment details', async () => {
  const ctx = setupTest();

  const ink = {
    provider: 'paints',
    credential: 'deployment:ink',
    model: 'sketch',
    prices: { '1024x1024': 1, '1536x1024': 2, '1024x1536': 2 },
  };

  const list = buildModelListTool([], {
    default: 'ink',
    profiles: { chalk: { ...ink, model: 'mural' }, ink },
  });

  const images = await ctx.runList(list, 'image', ['image.draw']);
  const unavailable = await ctx.runList(list, 'image', ['task.start']);

  expect(unavailable).toStrictEqual({ status: 'ok', result: { models: [] } });

  expect(images).toStrictEqual({
    status: 'ok',
    result: {
      models: [
        { profile: 'chalk', model: 'mural', isDefault: false },
        { profile: 'ink', model: 'sketch', isDefault: true },
      ],
    },
  });
});
