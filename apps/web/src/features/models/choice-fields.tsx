import type { ReactNode } from 'react';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildChoice } from './build-choice.ts';
import { fieldStyles } from './field-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import type { ShownChoice, ShownModel, ShownProvider } from './types.ts';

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

    const choice = { provider: option.provider.id, model: option.model.id, effort };

    props.onPick(buildChoice(props.current, choice));
  };

  return (
    <>
      <div className={fieldStyles.pair}>
        <label className={pageStyles.field}>
          Model
          <select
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
              <optgroup key={provider.id} label={formatGroup(provider)}>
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
        {picked === null || found === null ? null : (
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
        )}
      </div>
      {picked === null || found === null ? null : (
        <>
          <div className={pageStyles.muted}>
            <p>
              <strong>{formatGroup(found.provider)}</strong> · {formatPrices(found.model.prices)}
            </p>
            {found.model.prices?.longPrompt === undefined ? null : (
              <p>
                Over {found.model.prices.longPrompt.overTokens.toLocaleString('en')} input tokens,
                the whole request costs {formatPrices(found.model.prices.longPrompt)}
              </p>
            )}
            {found.provider.state !== 'connected' && found.provider.connect !== 'none' ? (
              <p>Connect this provider before using the model.</p>
            ) : null}
          </div>
          <Disclosure label="More settings">
            <div className={pageStyles.stack}>
              <label className={pageStyles.field}>
                Keep the prompt cache for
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
                  <option value="minutes">Minutes</option>
                  <option value="hour">An hour</option>
                </select>
              </label>
              {found.model.prices === null ? (
                <p className={pageStyles.muted}>An hour may cost more to write.</p>
              ) : (
                <p className={pageStyles.muted}>
                  {formatCachePrices(found.model.prices, picked.cacheFor)}
                  {found.model.prices.longPrompt === undefined ? null : (
                    <>
                      {' '}
                      Over {found.model.prices.longPrompt.overTokens.toLocaleString('en')} input
                      tokens — {formatCachePrices(found.model.prices.longPrompt, picked.cacheFor)}
                    </>
                  )}
                </p>
              )}
              {found.model.canPinUpstream ? (
                <TextField
                  hint="nixie counts the price that this page shows for the model, though this provider may ask another."
                  label={`Only from this provider behind ${found.provider.name}`}
                  onChange={(event) => {
                    props.onPick(toPinned(picked, event.target.value));
                  }}
                  placeholder="Any"
                  type="text"
                  value={picked.upstream ?? ''}
                />
              ) : null}
            </div>
          </Disclosure>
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

function formatCachePrices(
  prices: NonNullable<ShownModel['prices']>,
  duration: ShownChoice['cacheFor'],
): string {
  const write = duration === 'hour' ? prices.cacheWrite1h : prices.cacheWrite;

  return `Cache reads $${String(prices.cachedInput ?? prices.input)} · writes $${String(write ?? prices.input)} per million tokens.`;
}

function toPinned(choice: ShownChoice, text: string): ShownChoice {
  const { upstream: _upstream, ...rest } = choice;
  const upstream = text.trim();

  return upstream === '' ? rest : { ...rest, upstream };
}
