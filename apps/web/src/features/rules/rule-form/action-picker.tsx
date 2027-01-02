import { Loading, ReadFailure } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { ChoiceList } from './choice-list.tsx';
import { formatActionGroup } from './format-action-group.ts';
import { PickerDialog } from './picker-dialog.tsx';
import { useRuleActions } from './use-rule-actions.ts';

interface ActionPickerProps {
  readonly effects: string;
  readonly onChange: (effects: string) => void;
}

export function ActionPicker(props: ActionPickerProps): ReactNode {
  return (
    <PickerDialog
      closeLabel="Close action list"
      heading="Choose effects"
      openLabel="Find an action"
    >
      <ActionList {...props} />
    </PickerDialog>
  );
}

function ActionList(props: ActionPickerProps): ReactNode {
  const listed = useRuleActions();

  return (
    <>
      <p>An effect covers every operation listed under it.</p>
      {listed.isLoading ? <Loading>Loading actions…</Loading> : null}
      {listed.error === null ? null : (
        <ReadFailure
          isRetrying={false}
          onRetry={() => {
            void listed.refetch();
          }}
          reason={describeRequestError(listed.error)}
        >
          Actions did not load. You can still enter effects manually.
        </ReadFailure>
      )}
      <ChoiceList
        choices={listed.current
          ?.toSorted((left, right) => left.effect.localeCompare(right.effect))
          .map((action) => ({
            value: action.effect,
            label: <code>{action.effect}</code>,
            detail:
              action.operations.length === 0
                ? 'Background work'
                : `Used by ${new Intl.ListFormat('en').format(action.operations)}`,
            group: formatActionGroup(action.effect),
            words: [action.effect, ...action.operations],
          }))}
        emptyWords="No effects found. You can still enter a pattern in Actions."
        lines={props.effects}
        onLines={props.onChange}
        searchLabel="Search operations and effects"
      />
    </>
  );
}
