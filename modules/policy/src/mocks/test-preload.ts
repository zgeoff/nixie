import { afterEach, beforeEach } from 'bun:test';
import { toolShapes } from '../utils/tool-shapes';

// Policy tests run without a server to register the computer's tools.
beforeEach(() => {
  toolShapes.set([
    { kind: 'temporary', tools: ['computer.browser_click', 'computer.browser_fill'] },
    { kind: 'command', tool: 'computer.run', argument: 'command' },
    {
      kind: 'destination',
      name: 'computer-screen-acts',
      tools: ['computer.screen_click', 'computer.screen_type'],
    },
  ]);
});

afterEach(() => {
  toolShapes.set([]);
});
