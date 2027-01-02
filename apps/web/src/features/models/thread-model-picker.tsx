import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ThreadModelPickerProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

const name = css({ flexShrink: '0' });

// A long model name shrinks to the row, so the page never scrolls sideways.
const select = css({ minWidth: '0' });

export function ThreadModelPicker(props: ThreadModelPickerProps): ReactNode {
  const nixie = useNixieClient();
  const input = props.agentID === undefined ? {} : { agentID: props.agentID };
  const models = useQuery(buildOperationQuery(nixie, 'models.list', input));
  const choices = models.data?.models ?? [];
  const busy = props.disabled === true || (props.inline === true && models.isPending);
  const chosen = props.model !== '';
  const found = choices.some((model) => model.name === props.model);
  const checked = models.isSuccess && !models.isFetching;
  const onAvailabilityChange = props.onAvailabilityChange;
  const unavailable = onAvailabilityChange !== undefined && chosen && checked && !found;

  useEffect(() => {
    onAvailabilityChange?.(!chosen || (checked && found));
  }, [checked, chosen, found, onAvailabilityChange]);

  return (
    <div>
      <label className={pageStyles.check}>
        <span className={props.inline === true ? css({ srOnly: true }) : name}>
          {props.label ?? 'Model'}
        </span>
        <select
          className={props.inline === true ? pageStyles.select : select}
          disabled={busy}
          aria-busy={busy}
          value={props.model}
          onChange={(event) => {
            props.onChange(event.currentTarget.value);
          }}
        >
          <option value="">{props.emptyLabel ?? 'Agent’s default'}</option>
          {!chosen || found ? null : (
            <option value={props.model} disabled={unavailable}>
              {props.model}
            </option>
          )}
          {choices.map((model) => (
            <option key={model.name} value={model.name}>
              {model.name}
            </option>
          ))}
        </select>
      </label>
      {unavailable ? (
        <p role="alert">
          {props.model} is no longer available. Choose another model to start the thread.
        </p>
      ) : null}
      {onAvailabilityChange !== undefined && chosen && models.isFetching ? (
        <p role="status">Checking the selected model…</p>
      ) : null}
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
