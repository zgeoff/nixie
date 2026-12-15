import { actionsConfigSchema } from '@heynixie/actions';
import { apiConfigSchema } from '@heynixie/api';
import { backupConfigSchema } from '@heynixie/backup';
import { voiceConfigSchema } from '@heynixie/calls';
import { buildDurationSchema } from '@heynixie/clock';
import { codingConfigSchema } from '@heynixie/coding';
import { codeConfigSchema } from '@heynixie/connectors/code';
import { computerConfigSchema } from '@heynixie/connectors/computer';
import { imagesConfigSchema } from '@heynixie/connectors/image';
import { searchConfigSchema } from '@heynixie/connectors/search';
import { timeConfigSchema } from '@heynixie/connectors/time';
import { webFetchConfigSchema } from '@heynixie/connectors/web';
import { definitionsConfigSchema } from '@heynixie/definitions';
import { devicesConfigSchema } from '@heynixie/devices';
import { googleConfigSchema } from '@heynixie/google';
import { mailConfigSchema } from '@heynixie/mail';
import { mcpConfigSchema } from '@heynixie/mcp';
import { memoryConfigSchema } from '@heynixie/memory';
import { collectGatewayPriceIssues, collectMissingPriceIssues, planLogin } from '@heynixie/models';
import { notebookConfigSchema } from '@heynixie/notebook';
import { policyConfigSchema } from '@heynixie/policy/rules';
import { projectConfigSchema } from '@heynixie/projects';
import { quietHoursSchema } from '@heynixie/proposals';
import { remindersConfigSchema } from '@heynixie/reminders';
import { skillsConfigSchema } from '@heynixie/skills';
import { tasksConfigSchema } from '@heynixie/tasks/task';
import { toolsConfigSchema } from '@heynixie/tools/registry';
import { wakeRulesConfigSchema } from '@heynixie/triggers/wake';
import { turnInputLogConfigSchema } from '@heynixie/turn-inputs';
import { vaultConfigSchema } from '@heynixie/vault';
import { walletConfigSchema } from '@heynixie/wallet';
import { z } from 'zod';
import { channelsSectionSchema } from '../channels/channels-section-schema';
import { erasureConfigSchema } from '../config/erasure-config-schema';
import { forgetNoticesConfigSchema } from '../config/forget-notices-config-schema';
import { modelCredentialConfigSchema } from '../config/model-credential-config-schema';
import { serverConfigSchema } from '../config/server-config-schema';
import { listFeaturesOn } from '../feature/list-features-on';
import { serverAssembly } from '../feature/server-assembly';
import type { ServerAssembly } from '../feature/types';
import { imageProviderAPI, isImageProviderID } from '../part/image-provider-api';
import { phoneSectionSchema } from '../phone/phone-section-schema';
import { sandboxSections } from '../sandbox/sandbox-sections';
import { displayConfigSchema } from '../spend/display-config-schema';
import { spendStopSchema } from '../spend/spend-stop-schema';
import { ownerConfigSchema } from '../utils/owner-config-schema';
import { approvalsSectionSchema } from './approvals-section-schema';
import { listenSectionSchema } from './listen-section-schema';
import { modelSections } from './model-sections';

export const deploymentConfigSchema = buildDeploymentConfigSchema(serverAssembly);

export function buildDeploymentConfigSchema(assembly: ServerAssembly) {
  return z
    .strictObject({
      server: serverConfigSchema.default(serverConfigSchema.parse({})),
      owner: ownerConfigSchema.default(ownerConfigSchema.parse({})),
      api: apiConfigSchema.default(apiConfigSchema.parse({})),
      ...modelSections,
      ...sandboxSections,
      definitions: definitionsConfigSchema,
      web_fetch: webFetchConfigSchema.default(webFetchConfigSchema.parse({})),
      computer: computerConfigSchema.optional(),
      code: codeConfigSchema.optional(),
      search: searchConfigSchema.optional(),
      images: imagesConfigSchema.nullable().default(null),
      listen: listenSectionSchema.optional(),
      time: timeConfigSchema.default(timeConfigSchema.parse({})),
      tools: toolsConfigSchema.default(toolsConfigSchema.parse({})),
      conversation: z
        .strictObject({
          wake_after: buildDurationSchema()
            .describe(
              'How long the loop conversation waits after a turn before the clock wakes it, such as 15m. Omit to leave the clock off.',
            )
            .optional(),
        })
        .optional(),
      tasks: tasksConfigSchema.default(tasksConfigSchema.parse({})),
      reminders: remindersConfigSchema.nullable().default(remindersConfigSchema.parse({})),
      actions: actionsConfigSchema.default(actionsConfigSchema.parse({})),
      memory: memoryConfigSchema.default(memoryConfigSchema.parse({})),
      notebook: notebookConfigSchema.default(notebookConfigSchema.parse({})),
      projects: projectConfigSchema.default(projectConfigSchema.parse({})),
      forget_notices: forgetNoticesConfigSchema.default(forgetNoticesConfigSchema.parse({})),
      model_credential: modelCredentialConfigSchema.optional(),
      erasure: erasureConfigSchema.default(erasureConfigSchema.parse({})),
      mcp: mcpConfigSchema.optional(),
      policy: policyConfigSchema.default(policyConfigSchema.parse({})),
      approvals: approvalsSectionSchema.default(approvalsSectionSchema.parse({})),
      quiet_hours: quietHoursSchema.optional(),
      skills: skillsConfigSchema.default(skillsConfigSchema.parse({})),
      backup: backupConfigSchema.default(backupConfigSchema.parse({})),
      turn_input_log: turnInputLogConfigSchema.optional(),
      spendStop: spendStopSchema.optional(),
      display: displayConfigSchema.optional(),
      coding: codingConfigSchema.optional(),
      voice: voiceConfigSchema.optional(),
      devices: devicesConfigSchema.optional(),
      channels: channelsSectionSchema.optional(),
      mail: mailConfigSchema.optional(),
      phone: phoneSectionSchema.optional(),
      vault: vaultConfigSchema.optional(),
      wallet: walletConfigSchema.optional(),
      google: googleConfigSchema.optional(),
      gmail: z
        .never({ error: 'The gmail section moved under google: write google: { gmail: { … } }' })
        .optional(),
      wake_rules: wakeRulesConfigSchema.default(wakeRulesConfigSchema.parse({})),
    })
    .superRefine((config, issues) => {
      if (config.sandbox.adapter === 'imp' && config.imp === undefined) {
        issues.addIssue({
          code: 'custom',
          path: ['imp'],
          message: 'the imp section is unset, and the imp sandbox adapter needs it',
        });
      }

      const enabled = listFeaturesOn(config);

      for (const feature of serverAssembly.features) {
        if (
          feature.id !== 'always' &&
          enabled.includes(feature.id) &&
          !assembly.features.some((selected) => selected.id === feature.id)
        ) {
          issues.addIssue({
            code: 'custom',
            path: [feature.id],
            message: `this server does not include the ${feature.id} feature`,
          });
        }
      }

      for (const feature of assembly.features) {
        if (!('part' in feature) || !enabled.includes(feature.id)) {
          continue;
        }

        for (const need of feature.part.needs) {
          const owner = assembly.providers.find((provider) => provider.name === need)?.feature;

          if (owner !== undefined && !enabled.includes(owner)) {
            issues.addIssue({
              code: 'custom',
              path: [owner],
              message: `the ${owner} section is unset, and the ${feature.id} needs it`,
            });
          }
        }
      }

      for (const [key, profile] of Object.entries(config.images?.profiles ?? {})) {
        if (!isImageProviderID(profile.provider)) {
          issues.addIssue({
            code: 'custom',
            path: ['images', 'profiles', key, 'provider'],
            message: `the provider ${profile.provider} is no image provider of this nixie; use one of ${Object.keys(imageProviderAPI).join(', ')}`,
          });
        }
      }

      // Without a gateway, a task counts its model calls against its dollar limit by the profile's
      // prices. With one, the gateway prices each reply, and a profile sets none. A models section
      // that failed its own checks is not yet in its final shape, so the price check waits for it.
      if (issues.issues.length === 0) {
        const priceIssues =
          config.spendStop === undefined
            ? collectMissingPriceIssues(config.models)
            : collectGatewayPriceIssues(config.models.profiles);

        for (const issue of priceIssues) {
          issues.addIssue({ code: 'custom', path: [...issue.path], message: issue.message });
        }
      }

      // the server reaches the gateway's logins through the spendStop section
      if (config.spendStop === undefined) {
        for (const [id, profile] of Object.entries(config.models.profiles)) {
          if (planLogin.isProfile(profile)) {
            issues.addIssue({
              code: 'custom',
              path: ['models', 'profiles', id, 'plan_login'],
              message: `the profile ${id} sets plan_login, and the spendStop section is unset, which the server needs to reach the model gateway's logins`,
            });
          }
        }
      }
    });
}

export type DeploymentConfig = z.infer<typeof deploymentConfigSchema>;
