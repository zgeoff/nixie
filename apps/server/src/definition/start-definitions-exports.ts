import type { DefinitionsExportSweep, TaskSeedContext } from '@heynixie/definitions';
import {
  buildPromptChangeKind,
  buildRuleChangeKind,
  buildSkillChangeKind,
  buildTaskChangeKind,
  startDefinitionsExportSweep,
} from '@heynixie/definitions';
import { buildGitHubDefinitionsRepo } from '@heynixie/definitions-repo-github';
import type { Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import type { Cleanup } from '../types';
import type { DefinitionsExportSettings } from './resolve-definitions-export';

export interface DefinitionsExportsOptions {
  readonly log: Log;
  readonly tasks: TaskSeedContext;
  readonly settings: DefinitionsExportSettings | null;
  readonly cleanup: Cleanup;

  readonly logEvent: Logger;
}

export async function startDefinitionsExports(
  options: DefinitionsExportsOptions,
): Promise<DefinitionsExportSweep | null> {
  if (options.settings === null) {
    return null;
  }

  const text = options.settings.text;

  const sweep = startDefinitionsExportSweep({
    log: options.log,
    repo: buildGitHubDefinitionsRepo(options.settings.repo),
    kinds: [
      buildSkillChangeKind(text),
      buildPromptChangeKind(options.log, text),
      buildRuleChangeKind(),
      buildTaskChangeKind({
        log: options.log,
        tasks: options.tasks,
        onHeld: () => {
          options.logEvent('definitions.export_skipped', { reason: 'repo_holds_changes' }, 'info');
        },
      }),
    ],
    onError: (error) => {
      options.logEvent('definitions.export_failed', toErrorFields(error), 'error');
    },
  });

  await options.cleanup.defer(() => sweep.stop());

  return sweep;
}
