import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildChoice } from './build-choice.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import type { ModelsRead, ShownChoice, ShownProvider } from './types.ts';

export interface RoleFormProps {
  readonly role: 'conversation' | 'task' | 'small';
  readonly label: string;

  // What the role does with no model of its own, or null for a role that needs one.
  readonly none: string | null;
  readonly models: ModelsRead;
}

const select = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  maxWidth: 'full',
  minHeight: '9',
  padding: '1',
});

// Picks the model and the effort of one role.
export function RoleForm(props: RoleFormProps): ReactNode {
  const models = props.models;
  const providers = models.providers;
  const chosen = models[props.role];
  const headingID = useId();
  const press = usePress('models.choose', models);
  const queryClient = useQueryClient();
  const current = chosen?.choice ?? null;
  const waiting = chosen?.waiting ?? null;

  // null follows what nixie has, until the user picks something else.
  const [draft, setDraft] = useState<{ readonly choice: ShownChoice | null } | null>(null);
  const picked = draft === null ? current : draft.choice;
  const found = picked === null ? null : findShownModel(providers, picked);

  const choose = useMutation({
    mutationFn: () => runOperation(press, { [props.role]: picked }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: buildOperationKey('models.read') });

      setDraft(null);
    },
  });

  const updateModel = (value: string): void => {
    const option = providers
      .flatMap((provider) => provider.models.map((model) => ({ provider, model })))
      .find((candidate) => toValue(candidate.provider.id, candidate.model.id) === value);

    const effort = option?.model.efforts[0];

    setDraft({
      choice:
        option === undefined || effort === undefined
          ? null
          : buildChoice(current, { provider: option.provider.id, model: option.model.id, effort }),
    });
  };

  const isSwitch =
    props.role === 'conversation' &&
    current !== null &&
    found !== null &&
    found.provider.id !== current.provider;

  return (
    <form
      aria-labelledby={headingID}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        choose.mutate();
      }}
    >
      <h3 id={headingID}>{props.label}</h3>
      {waiting === null ? null : <p role="alert">{waiting}</p>}
      <div className={pageStyles.actions}>
        <select
          aria-label="Model"
          className={select}
          onChange={(event) => {
            updateModel(event.target.value);
          }}
          value={picked === null ? '' : toValue(picked.provider, picked.model)}
        >
          <option disabled={props.none === null} value="">
            {props.none ?? 'Choose a model'}
          </option>
          {picked !== null && found === null ? (
            <option disabled value={toValue(picked.provider, picked.model)}>
              {picked.model}, which is no longer offered
            </option>
          ) : null}
          {providers.map((provider) => (
            <optgroup key={provider.id} label={formatGroup(provider)}>
              {provider.models.map((model) => (
                <option key={model.id} value={toValue(provider.id, model.id)}>
                  {model.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {picked === null || found === null ? null : (
          <select
            aria-label="Effort"
            className={select}
            onChange={(event) => {
              setDraft({ choice: { ...picked, effort: event.target.value } });
            }}
            value={picked.effort}
          >
            {found.model.efforts.map((effort) => (
              <option key={effort} value={effort}>
                {effort}
              </option>
            ))}
          </select>
        )}
        <button
          className={pageStyles.button}
          disabled={draft === null || choose.isPending}
          type="submit"
        >
          Use it
        </button>
      </div>
      {found === null ? null : (
        <p className={pageStyles.muted}>{formatPrices(found.model.prices)}</p>
      )}
      {isSwitch ? (
        <p role="note">
          The conversation goes on in a new transcript that opens with a summary of this one. The
          summary goes to {found.provider.name}.
        </p>
      ) : null}
      <PressWait press={press} />
      {choose.isError ? (
        <p role="alert">{describePressError('The choice was not saved.', choose.error)}</p>
      ) : null}
    </form>
  );
}

function toValue(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

function formatGroup(provider: ShownProvider): string {
  return provider.state === 'connected' ? provider.name : `${provider.name} (not connected)`;
}
