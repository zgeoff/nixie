import { actionsProjection } from '@heynixie/actions';
import { apiProjections, proposalsProjection } from '@heynixie/api';
import { budgetProjections } from '@heynixie/budgets';
import { codingProjections } from '@heynixie/coding';
import {
  ruleFiresProjection,
  runtimeTaskDefinitionsProjection,
  suggestedRuleAnswersProjection,
  suggestedRuleGroupsProjection,
  taskDefinitionExportsProjection,
} from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { mailMessagesProjection } from '@heynixie/mail';
import { mcpProjections } from '@heynixie/mcp';
import { memoryProjections } from '@heynixie/memory';
import { notebookProjections } from '@heynixie/notebook';
import { placesProjection } from '@heynixie/policy/place';
import { remindersProjections } from '@heynixie/reminders';
import { sandboxesProjection } from '@heynixie/sandbox';
import { spendProjections } from '@heynixie/spend';
import { tasksProjections } from '@heynixie/tasks/task';
import { triggersProjections } from '@heynixie/triggers/source';
import { runtimeFeatures } from '../feature/runtime-features';

export function buildServerLog(writer: Writer, deploymentKey: CryptoKey): Log {
  return {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...tasksProjections,
      ...triggersProjections,
      ...codingProjections,
      mailMessagesProjection,
      ...remindersProjections,
      actionsProjection,
      sandboxesProjection,
      ...apiProjections,
      ...mcpProjections,
      ...memoryProjections,
      ...notebookProjections,
      ruleFiresProjection,
      suggestedRuleAnswersProjection,
      suggestedRuleGroupsProjection,
      runtimeTaskDefinitionsProjection,
      taskDefinitionExportsProjection,
      placesProjection,
      proposalsProjection,
      ...spendProjections,
      ...budgetProjections,
      ...runtimeFeatures.flatMap((feature) => feature.history.projections),
    ],
  };
}
