import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import type { OpenActions } from './pick-open-actions.ts';
import { pickOpenActions } from './pick-open-actions.ts';

// What a task has under way, split by whether it has begun. null while the page doesn't ask, and until
// nixie answers.
export function useOpenActions(taskID: string, isAsked: boolean): OpenActions | null {
  const nixie = useNixieClient();

  const activity = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', {
      about: { type: TASK_SUBJECT_TYPE, id: taskID },
      state: 'open',
    }),
    enabled: isAsked,
  });

  return isAsked && activity.data !== undefined ? pickOpenActions(activity.data.records) : null;
}
