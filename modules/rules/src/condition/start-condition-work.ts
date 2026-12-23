import { conditionWork } from './condition-work.ts';

export function startConditionWork(zone: string | null): void {
  conditionWork.loweredUnits = 0;
  conditionWork.comparedValues = 0;
  conditionWork.exceeded = false;
  conditionWork.missedZone = false;
  conditionWork.zone = zone;
}
