import { FieldGrid, Select, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { AccountPicker } from './account-picker.tsx';
import { buildChoice } from './build-choice.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import type { ShownChoice, ShownModel, ShownProvider } from './types.ts';

interface ChoiceFieldsProps {
  readonly children?: ReactNode;
  readonly providers: readonly ShownProvider[];
  readonly purpose: string;
  readonly isDisabled: boolean;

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
  const isDisabled = props.isDisabled;
  const found = picked === null ? null : findShownModel(providers, picked);
  const hasModels = providers.some((provider) => provider.models.length > 0);
  const prices = found?.model.prices ?? null;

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
      <Select
        data-dialog-focus=""
        disabled={isDisabled || (!hasModels && (props.none === null || picked === null))}
        hint={found === null ? null : formatModelPrices(prices)}
        label="Model"
        missingOption={
          picked !== null && found === null
            ? {
                label: `${picked.model} from ${picked.provider}, which is no longer offered`,
                value: toValue(picked.provider, picked.model),
              }
            : undefined
        }
        onChange={(event) => {
          updateModel(event.target.value);
        }}
        value={picked === null ? '' : toValue(picked.provider, picked.model)}
      >
        <option disabled={props.none === null} value="">
          {props.none ?? (hasModels ? 'Choose a model' : 'No models available')}
        </option>
        {providers.map((provider) => (
          <optgroup key={provider.id} label={provider.name}>
            {provider.models.map((model) => (
              <option
                disabled={model.efforts.length === 0}
                key={model.id}
                value={toValue(provider.id, model.id)}
              >
                {model.name}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      {props.children}
      {picked === null || found === null ? null : (
        <>
          {found.provider.connect === 'none' ? null : (
            <AccountPicker
              connectionID={picked.connectionID ?? null}
              isDisabled={isDisabled}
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
              provider={picked.provider}
              purpose={props.purpose}
            />
          )}
          <FieldGrid>
            <Select
              disabled={isDisabled}
              label="Effort"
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
            </Select>
            <Select
              disabled={isDisabled}
              hint={`${formatCachePrices(prices, picked.cacheFor)}The provider may ignore this.`}
              label="Prompt cache preference"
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
            </Select>
          </FieldGrid>
          {found.model.canPinUpstream ? (
            <TextField
              disabled={isDisabled}
              hint={`Leave it blank to let ${found.provider.name} choose. Prices can differ.`}
              label="Upstream provider"
              onChange={(event) => {
                props.onPick(toPinned(picked, event.target.value));
              }}
              placeholder="Any"
              value={picked.upstream ?? ''}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function toValue(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

function formatModelPrices(prices: ShownModel['prices']): string {
  const long = prices?.longPrompt;

  return long === undefined
    ? formatPrices(prices)
    : `${formatPrices(prices)}. A prompt over ${long.overTokens.toLocaleString('en')} tokens costs ${formatPrices(long)}.`;
}

function formatCachePrices(
  prices: ShownModel['prices'],
  duration: ShownChoice['cacheFor'],
): string {
  if (prices === null) {
    return '';
  }

  const long = prices.longPrompt;

  const longRates =
    long === undefined
      ? ''
      : `, or ${formatCacheRates(long, duration)} for a prompt over ${long.overTokens.toLocaleString('en')} tokens`;

  return `${formatCacheRates(prices, duration)} per million tokens${longRates}. `;
}

function formatCacheRates(
  rates: Omit<NonNullable<ShownModel['prices']>, 'longPrompt'>,
  duration: ShownChoice['cacheFor'],
): string {
  const write = duration === 'hour' ? rates.cacheWrite1h : rates.cacheWrite;

  return `$${String(rates.cachedInput ?? rates.input)} to read and $${String(write ?? rates.input)} to write`;
}

function toPinned(choice: ShownChoice, text: string): ShownChoice {
  const { upstream: _upstream, ...rest } = choice;
  const upstream = text.trim();

  return upstream === '' ? rest : { ...rest, upstream };
}
