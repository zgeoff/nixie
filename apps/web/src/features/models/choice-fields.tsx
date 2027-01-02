import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AccountPicker } from './account-picker.tsx';
import { buildChoice } from './build-choice.ts';
import { fieldStyles } from './field-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import type { ShownChoice, ShownModel, ShownProvider } from './types.ts';

export interface ChoiceFieldsProps {
  readonly children?: ReactNode;
  readonly providers: readonly ShownProvider[];
  readonly purpose: string;

  // The choice that nixie has, whose cache time and pinned provider belong to its model.
  readonly current: ShownChoice | null;
  readonly picked: ShownChoice | null;

  // What no choice means, or null where one is needed.
  readonly none: string | null;
  readonly onPick: (choice: ShownChoice | null) => void;
}

// Picks a model, its effort and what belongs to the model alone.
export function ChoiceFields(props: ChoiceFieldsProps): ReactNode {
  const providers = props.providers.filter(
    (product) =>
      product.connect === 'none' || product.purposes.some((use) => use.id === props.purpose),
  );

  const picked = props.picked;
  const found = picked === null ? null : findShownModel(providers, picked);
  const hasModels = providers.some((provider) => provider.models.length > 0);

  const updateModel = (value: string): void => {
    const option = providers
      .flatMap((provider) => provider.models.map((model) => ({ provider, model })))
      .find((candidate) => toValue(candidate.provider.id, candidate.model.id) === value);

    const effort = option?.model.efforts[0];

    if (option === undefined || effort === undefined) {
      props.onPick(null);

      return;
    }

    const choice = {
      provider: option.provider.id,
      model: option.model.id,
      effort,
      ...(picked?.provider === option.provider.id && picked.connectionID !== undefined
        ? { connectionID: picked.connectionID }
        : {}),
    };

    props.onPick(buildChoice(props.current, choice));
  };

  return (
    <>
      <label className={pageStyles.field}>
        Model
        <select
          data-dialog-focus=""
          className={pageStyles.select}
          disabled={!hasModels && (props.none === null || picked === null)}
          onChange={(event) => {
            updateModel(event.target.value);
          }}
          value={picked === null ? '' : toValue(picked.provider, picked.model)}
        >
          <option disabled={props.none === null} value="">
            {props.none ?? (hasModels ? 'Choose a model' : 'No models available')}
          </option>
          {picked !== null && found === null ? (
            <option disabled value={toValue(picked.provider, picked.model)}>
              {picked.model} from {picked.provider}, which is no longer offered
            </option>
          ) : null}
          {providers.map((provider) => (
            <optgroup key={provider.id} label={provider.name}>
              {provider.models.map((model) => (
                <option
                  key={model.id}
                  disabled={model.efforts.length === 0}
                  value={toValue(provider.id, model.id)}
                >
                  {model.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      {props.children}
      {picked === null || found === null ? null : (
        <>
          {found.provider.connect === 'none' ? null : (
            <AccountPicker
              purpose={props.purpose}
              provider={picked.provider}
              connectionID={picked.connectionID ?? null}
              onPick={(connectionID) => {
                props.onPick(
                  buildChoice(props.current, {
                    provider: picked.provider,
                    model: picked.model,
                    effort: picked.effort,
                    ...(connectionID === null ? {} : { connectionID }),
                  }),
                );
              }}
            />
          )}
          {picked.connectionID === undefined && found.provider.connect !== 'none' ? (
            <p className={pageStyles.muted}>Choose an account before this model can run.</p>
          ) : null}
          <div className={fieldStyles.pair}>
            <label className={pageStyles.field}>
              Effort
              <select
                className={pageStyles.select}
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
            </label>

            <label className={pageStyles.field}>
              Prompt cache preference
              <select
                className={pageStyles.select}
                onChange={(event) => {
                  props.onPick({
                    ...picked,
                    cacheFor: event.target.value === 'hour' ? 'hour' : 'minutes',
                  });
                }}
                value={picked.cacheFor ?? 'minutes'}
              >
                <option value="minutes">Short</option>
                <option value="hour">Long</option>
              </select>
            </label>
          </div>
          {found.model.canPinUpstream ? (
            <TextField
              hint={`Leave blank to let ${found.provider.name} choose. Upstream prices may differ.`}
              label="Upstream provider"
              onChange={(event) => {
                props.onPick(toPinned(picked, event.target.value));
              }}
              placeholder="Any"
              type="text"
              value={picked.upstream ?? ''}
            />
          ) : null}

          <div
            className={css({
              textStyle: 'note',
              color: 'text.muted',
              display: 'grid',
              gap: '1',
              borderInlineStartWidth: '3px',
              borderColor: 'border.slip',
              paddingInlineStart: '3',
            })}
          >
            <strong>{found.provider.name}</strong>
            <p>
              {found.model.prices === null ? 'Price unknown' : formatPrices(found.model.prices)}
            </p>
            {found.model.prices === null ? null : (
              <p>{formatCachePrices(found.model.prices, picked.cacheFor)}</p>
            )}
            {found.model.prices?.longPrompt === undefined ? null : (
              <>
                <p>
                  Over {found.model.prices.longPrompt.overTokens.toLocaleString('en')} input tokens,
                  the whole request costs {formatPrices(found.model.prices.longPrompt)}
                </p>
                <p>{formatCachePrices(found.model.prices.longPrompt, picked.cacheFor)}</p>
              </>
            )}
            <p>Your provider sets the cache duration and may ignore this preference.</p>
          </div>
        </>
      )}
    </>
  );
}

function toValue(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

function toPinned(choice: ShownChoice, text: string): ShownChoice {
  const { upstream: _upstream, ...rest } = choice;
  const upstream = text.trim();

  return upstream === '' ? rest : { ...rest, upstream };
}

function formatCachePrices(
  prices: NonNullable<ShownModel['prices']>,
  duration: ShownChoice['cacheFor'],
): string {
  const write = duration === 'hour' ? prices.cacheWrite1h : prices.cacheWrite;

  return `Cache reads $${String(prices.cachedInput ?? prices.input)} · writes $${String(write ?? prices.input)} per million tokens.`;
}
