import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatPrices } from './format-prices.ts';
import { OwnModelForm } from './own-model-form.tsx';
import type { ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface OfferedModelsProps {
  readonly provider: ShownProvider;
}

// What a provider offers and what it costs, with the form that adds a model the list lacks.
export function OfferedModels(props: OfferedModelsProps): ReactNode {
  const provider = props.provider;
  const [isAdding, setAdding] = useState(false);
  const removing = useModelsChange('models.set-model', provider, () => {});

  return (
    <details>
      <summary className={pageStyles.link}>Models and prices</summary>
      <div className={pageStyles.stack}>
        {provider.pricesFrom === null ? null : (
          <p className={pageStyles.muted}>
            Prices as listed on {provider.pricesFrom}. The provider may have changed them since.
          </p>
        )}
        <ul className={pageStyles.list}>
          {provider.models.map((model) => (
            <li className={pageStyles.row} key={model.id}>
              <div className={pageStyles.rowHeader}>
                <strong>{model.name}</strong>
                <span className={pageStyles.muted}>
                  {model.isYours ? 'As you typed it. ' : ''}
                  {formatPrices(model.prices)}
                </span>
                {model.isYours ? (
                  <button
                    aria-label={`Remove ${model.name}`}
                    className={pageStyles.button}
                    disabled={removing.isPending}
                    onClick={() => {
                      removing.mutate({ provider: provider.id, id: model.id, model: null });
                    }}
                    type="button"
                  >
                    Remove it
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        <PressWait press={removing.press} />
        {removing.isError ? (
          <p role="alert">{describePressError('The model was not removed.', removing.error)}</p>
        ) : null}
        {isAdding ? (
          <OwnModelForm
            onClose={() => {
              setAdding(false);
            }}
            provider={provider}
          />
        ) : (
          <button
            aria-label={`Add a model to ${provider.name}`}
            className={pageStyles.button}
            onClick={() => {
              setAdding(true);
            }}
            type="button"
          >
            Add a model
          </button>
        )}
      </div>
    </details>
  );
}
