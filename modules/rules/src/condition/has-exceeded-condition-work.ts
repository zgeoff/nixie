import { conditionWork } from './condition-work.ts';

export function hasExceededConditionWork(): boolean {
  return conditionWork.exceeded;
}
