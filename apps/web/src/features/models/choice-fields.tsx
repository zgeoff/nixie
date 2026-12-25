import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildChoice } from './build-choice.ts';
import { fieldStyles } from './field-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import type { ShownChoice, ShownProvider } from './types.ts';

export interface ChoiceFieldsProps {
  readonly providers: readonly ShownProvider[];

  // The choice that nixie has, whose cache time and pinned provider belong to its model.
  readonly current: ShownChoice | null;
  readonly picked: ShownChoice | null;

  // What no choice means, or null where one is needed.
  readonly none: string | null;
  readonly onPick: (choice: ShownChoice | null) => void;
}

// Picks a model, its effort and what belongs to the model alone.
export function ChoiceFields(props: ChoiceFieldsProps): ReactNode {
  const providers = props.providers;
  const picked = props.picked;
  const found = picked === null ? null : findShownModel(providers, picked);

  const updateModel = (value: string): void => {
    const option = providers
      .flatMap((provider) => provider.models.map((model) => ({ provider, model })))
      .find((candidate) => toValue(candidate.provider.id, candidate.model.id) === value);

    const effort = option?.model.efforts[0];

    if (option === undefined || effort === undefined) {
      props.onPick(null);

      return;
    }

    const choice = { provider: option.provider.id, model: option.model.id, effort };

    props.onPick(buildChoice(props.current, choice));
  };

  return (
    <>
      <div className={pageStyles.actions}>
        <select
          aria-label="Model"
          className={fieldStyles.field}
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
            className={fieldStyles.field}
            onChange={(event) => {
              props.onPick({ ...picked, effort: event.target.value });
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
      </div>
      {picked === null || found === null ? null : (
        <>
          <p className={pageStyles.muted}>{formatPrices(found.model.prices)}</p>
          <details>
            <summary className={pageStyles.muted}>More settings</summary>
            <div className={pageStyles.stack}>
              <label className={fieldStyles.label}>
                Keep the prompt cache for
                <select
                  className={fieldStyles.field}
                  onChange={(event) => {
                    props.onPick({
                      ...picked,
                      cacheFor: event.target.value === 'hour' ? 'hour' : 'minutes',
                    });
                  }}
                  value={picked.cacheFor ?? 'minutes'}
                >
                  <option value="minutes">Minutes</option>
                  <option value="hour">An hour, which costs more to write</option>
                </select>
              </label>
              {found.model.canPinUpstream ? (
                <div className={fieldStyles.group}>
                  <label className={fieldStyles.label}>
                    Only from this provider behind {found.provider.name}
                    <input
                      className={fieldStyles.field}
                      onChange={(event) => {
                        props.onPick(toPinned(picked, event.target.value));
                      }}
                      placeholder="Any"
                      type="text"
                      value={picked.upstream ?? ''}
                    />
                  </label>
                  <p className={pageStyles.muted}>
                    nixie counts the price that this page shows for the model. When this provider
                    asks another, change the price under Models and prices.
                  </p>
                </div>
              ) : null}
            </div>
          </details>
        </>
      )}
    </>
  );
}

function toValue(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

function formatGroup(provider: ShownProvider): string {
  return provider.state === 'connected' ? provider.name : `${provider.name} (not connected)`;
}

function toPinned(choice: ShownChoice, text: string): ShownChoice {
  const { upstream: _upstream, ...rest } = choice;
  const upstream = text.trim();

  return upstream === '' ? rest : { ...rest, upstream };
}
