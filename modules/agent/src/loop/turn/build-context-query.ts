import type { ContextQuery } from '../../types.ts';
import { collectGivenItems } from './collect-given-items.ts';
import { findFreshStart } from './find-fresh-start.ts';
import type { StepRun } from './types.ts';

type Asked = Pick<ContextQuery, 'text' | 'changed' | 'opening'>;

export function buildContextQuery(run: StepRun, asked: Asked, signal: AbortSignal): ContextQuery {
  const start = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  return {
    threadID: run.thread.threadID,
    actorID: run.runtime.actorID,
    zone: run.runtime.timeZone,
    text: asked.text,
    changed: asked.changed,
    epoch: (start ?? findFreshStart(run.records))?.eventID ?? 'start',
    givenItems: collectGivenItems(run.records),
    contextWindow: run.runtime.model?.contextWindow ?? 0,
    model: run.runtime.model?.model ?? null,
    opening: asked.opening,
    act: run.runtime.actForContext(signal),
  };
}
