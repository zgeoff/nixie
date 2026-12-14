import { taskReportToolName } from '@heynixie/tasks/runs';
import { silentEndToolName } from '../turn/build-silent-end-tool';
import type { StartedRun } from './read-started-run';

export function collectEndpointTools(run: Pick<StartedRun, 'options' | 'call'>): readonly string[] {
  return run.call === null
    ? [...new Set([...run.options.tools, silentEndToolName, taskReportToolName])]
    : [];
}
