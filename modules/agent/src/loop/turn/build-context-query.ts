import type { ContextQuery } from '../../types.ts';
import { collectEndedItems } from './collect-ended-items.ts';
import { collectGivenItems } from './collect-given-items.ts';
import type { StepRun } from './types.ts';

type Asked = Pick<ContextQuery, 'text' | 'changed' | 'opening'>;

export function buildContextQuery(run: StepRun, asked: Asked, signal: AbortSignal): ContextQuery {
  return {
    threadID: run.thread.threadID,
    actorID: run.runtime.actorID,
    zone: run.runtime.timeZone,
    text: asked.text,
    changed: asked.changed,
    givenItems: collectGivenItems(run.records),
    ...(asked.opening === null ? {} : { endedItems: collectEndedItems(run.records) }),
    contextWindow: run.runtime.model?.contextWindow ?? 0,
    model: run.runtime.model?.model ?? null,
    opening: asked.opening,
    act: run.runtime.actForContext(signal),
  };
}
