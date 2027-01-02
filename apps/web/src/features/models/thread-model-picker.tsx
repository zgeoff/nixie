import { Loading, Select, Stack } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import type { ThreadModelPickerProps } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function ThreadModelPicker(props: ThreadModelPickerProps): ReactNode {
  const nixie = useNixieClient();
  const input = props.agentID === undefined ? {} : { agentID: props.agentID };
  const models = useQuery(buildOperationQuery(nixie, 'models.list', input));
  const choices = models.data?.models ?? [];
  const isBusy = props.disabled === true || (props.inline === true && models.isPending);
  const isChosen = props.model !== '';
  const isFound = choices.some((model) => model.name === props.model);
  const isChecked = models.isSuccess && !models.isFetching;
  const onAvailabilityChange = props.onAvailabilityChange;
  const isGone = onAvailabilityChange !== undefined && isChosen && isChecked && !isFound;

  useEffect(() => {
    onAvailabilityChange?.(!isChosen || (isChecked && isFound));
  }, [isChecked, isChosen, isFound, onAvailabilityChange]);

  return (
    <Stack gap="tight">
      <Select
        aria-busy={isBusy}
        disabled={isBusy}
        error={
          isGone
            ? `${props.model} is no longer available. Choose another model to start the thread.`
            : undefined
        }
        label={props.label ?? 'Model'}
        labelPlacement={props.inline === true ? 'hidden' : 'side'}
        onChange={(event) => {
          props.onChange(event.currentTarget.value);
        }}
        value={props.model}
      >
        <option value="">{props.emptyLabel ?? 'Agent’s default'}</option>
        {!isChosen || isFound ? null : (
          <option disabled={isGone} value={props.model}>
            {props.model}
          </option>
        )}
        {choices.map((model) => (
          <option key={model.name} value={model.name}>
            {model.name}
          </option>
        ))}
      </Select>
      {onAvailabilityChange !== undefined && isChosen && models.isFetching ? (
        <Loading>Checking the selected model…</Loading>
      ) : null}
      <ReadProblem read={models}>The model choices did not load.</ReadProblem>
    </Stack>
  );
}
