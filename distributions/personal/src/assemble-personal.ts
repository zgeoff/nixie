import { assemblePlan } from '@heynixie/runtime';
import { planPersonal } from './plan-personal.ts';

// The personal app with no lifecycle, for a caller that opened the store itself.
export function assemblePersonal(dependencies: Parameters<typeof planPersonal>[0]) {
  return assemblePlan(planPersonal(dependencies));
}
