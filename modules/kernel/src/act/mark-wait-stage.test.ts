import { expect, test } from 'bun:test';
import { markWaitStage } from './mark-wait-stage.ts';
import type { WaitMarks } from './types.ts';

test('#markWaitStage records the step about to run', () => {
  const marks: WaitMarks = {
    current: null,
    waited: new Set(),
    signal: new AbortController().signal,
  };

  markWaitStage(marks, 'policy');

  expect(marks.current).toBe('policy');
});

test('#markWaitStage keeps the step that was running once the transaction is abandoned', () => {
  const abandoned = new AbortController();

  const marks: WaitMarks = { current: 'impact', waited: new Set(), signal: abandoned.signal };

  abandoned.abort();

  markWaitStage(marks, 'policy');

  expect(marks.current).toBe('impact');
});
