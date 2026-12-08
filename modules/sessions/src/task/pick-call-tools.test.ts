import { expect, test } from 'bun:test';
import { pickCallTools } from './pick-call-tools';

test("it keeps the conversation connectors, drops the tools that start work or report and those the feature leaves out, and adds the feature's own", () => {
  const tools = pickCallTools(
    [
      'calendar.list_events',
      'web.search',
      'pager.page',
      'task.start',
      'task.message',
      'worker.run',
      'task.report',
      'time.now',
    ],
    ['pager.end'],
    ['pager.page'],
  );

  expect(tools).toStrictEqual([
    'calendar.list_events',
    'web.search',
    'task.message',
    'time.now',
    'pager.end',
  ]);
});
