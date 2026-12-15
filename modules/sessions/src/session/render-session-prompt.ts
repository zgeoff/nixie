import type { DeferredToolGroup, PromptOverrides } from '@heynixie/prompts';
import { renderPrompt } from '@heynixie/prompts';
import type { TaskRunOpened } from '@heynixie/tasks/runs';
import type { TaskMessaging } from '@heynixie/tasks/task';
import { match } from 'ts-pattern';
import type { SessionFrame } from '../types';
import { pickEnvelopeLabel } from './pick-envelope-label';

export interface SessionPromptValues {
  readonly canSetReminder?: boolean;
  readonly taskID: string;
  readonly conversationClockEnabled?: boolean;

  readonly persona: string;
  readonly skillCatalog: string | null;
  readonly ownerName: string;

  readonly messaging: Pick<TaskMessaging, 'agentName' | 'directory' | 'ownerName' | 'unlisted'>;
  readonly prompts: PromptOverrides;

  // the groups of tools that the turn's model loads with a search, or absent when the turn loads
  // every tool in full
  readonly deferredTools?: readonly DeferredToolGroup[] | undefined;

  // the report of the step's open task run, or null for a step with none
  readonly report: TaskRunOpened['report'] | null;
}

export function renderSessionPrompt(frame: SessionFrame, values: SessionPromptValues): string {
  const owner = { name: values.ownerName };

  const session = {
    canSetReminder: values.canSetReminder !== false,
    persona: values.persona,
    skillCatalog: values.skillCatalog,
    owner,
    ...(frame.kind === 'conversation' && values.deferredTools !== undefined
      ? { deferredTools: values.deferredTools }
      : {}),
  };

  return match(frame)
    .with({ kind: 'conversation' }, () => {
      const prompt = renderPrompt('session', session, values.prompts);

      return values.conversationClockEnabled === true
        ? `${prompt}\n\nThe clock occasionally wakes you when nothing else has.`
        : prompt;
    })
    .with({ kind: 'call' }, (call) =>
      [renderPrompt('session', { ...session, isCall: true }, values.prompts), call.prompt].join(
        '\n\n',
      ),
    )
    .with({ kind: 'task' }, () => {
      const profile = values.messaging.directory.find((entry) => entry.taskID === values.taskID);

      return renderPrompt(
        'task',
        {
          persona: values.persona,
          skillCatalog: values.skillCatalog,
          owner,
          task: {
            name: profile?.name ?? values.taskID,
            brief: profile?.brief ?? '',
            reportTargetSentence: formatReportTargetSentence(values),
          },
        },
        values.prompts,
      );
    })
    .exhaustive();
}

// The sentence that names where the report of the task run goes: empty under the mode none, for a
// report with no target and for a step with no open task run.
function formatReportTargetSentence(values: SessionPromptValues): string {
  const report = values.report;

  if (report === null || report.mode === 'none' || report.target === null) {
    return '';
  }

  return ` Your report goes to ${pickEnvelopeLabel(values.messaging, report.target)}.`;
}
