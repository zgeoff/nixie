import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ThreadModelPickerProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function ThreadModelPicker(props: ThreadModelPickerProps): ReactNode {
  const nixie = useNixieClient();
  const input = props.agentID === undefined ? {} : { agentID: props.agentID };
  const models = useQuery(buildOperationQuery(nixie, 'models.list', input));
  const choices = models.data?.models ?? [];

  return (
    <div>
      <label className={pageStyles.check}>
        {props.label ?? 'Model'}
        <select
          value={props.model}
          onChange={(event) => {
            props.onChange(event.currentTarget.value);
          }}
        >
          <option value="">{props.emptyLabel ?? 'Agent’s default'}</option>
          {props.model === '' || choices.some((model) => model.name === props.model) ? null : (
            <option value={props.model}>{props.model}</option>
          )}
          {choices.map((model) => (
            <option key={model.name} value={model.name}>
              {model.name}
            </option>
          ))}
        </select>
      </label>
      {models.isError ? (
        <button
          className={pageStyles.button}
          type="button"
          onClick={() => {
            void models.refetch();
          }}
        >
          Reload model choices
        </button>
      ) : null}
    </div>
  );
}
