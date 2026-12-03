import type { WorkerDeps, WorkerPlan } from './types';
import { workerSystemPrompt } from './worker-system-prompt';

// The worker's instructions, followed by the catalog of the skills it can read. A worker without
// skill.read holds its covering skills for the gate alone, which shows them when they apply.
export async function readWorkerSystemPrompt(deps: WorkerDeps, plan: WorkerPlan): Promise<string> {
  if (plan.skills.length === 0 || !plan.tools.includes('skill.read') || deps.skills === undefined) {
    return workerSystemPrompt;
  }

  const catalog = await deps.skills.readCatalog({
    thread: plan.caller.thread,
    list: plan.skills,
    contextWindow: plan.target.harness.contextWindow,
  });

  return catalog === null ? workerSystemPrompt : `${workerSystemPrompt}\n\n${catalog}`;
}
