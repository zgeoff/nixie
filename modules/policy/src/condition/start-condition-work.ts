import { conditionWork } from './condition-work';

export function startConditionWork(): void {
  conditionWork.loweredUnits = 0;
  conditionWork.comparedValues = 0;
  conditionWork.exceeded = false;
}
