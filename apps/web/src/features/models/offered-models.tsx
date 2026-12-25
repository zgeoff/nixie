import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatPrices } from './format-prices.ts';
import { OwnModelForm } from './own-model-form.tsx';
import type { ShownModel, ShownProvider } from './types.ts';

export interface OfferedModelsProps {
  readonly provider: ShownProvider;
}

interface OpenForm {
  // null adds a model.
  readonly model: ShownModel | null;
}

// What a provider offers and what it costs, with the form that adds a model or changes one.
export function OfferedModels(props: OfferedModelsProps): ReactNode {
  const provider = props.provider;
  const [open, setOpen] = useState<OpenForm | null>(null);

  const close = (): void => {
    setOpen(null);
  };

  return (
    <details>
      <summary className={pageStyles.muted}>Models and prices</summary>
      <div className={pageStyles.stack}>
        {provider.pricesFrom === null ? null : (
          <p className={pageStyles.muted}>
            Prices as listed on {provider.pricesFrom}. The provider may have changed them since.
          </p>
        )}
        <ul className={pageStyles.list}>
          {provider.models.map((model) =>
            open?.model?.id === model.id ? (
              <li className={pageStyles.row} key={model.id}>
                <OwnModelForm model={model} onClose={close} provider={provider} />
              </li>
            ) : (
              <li className={pageStyles.row} key={model.id}>
                <span>{model.name}</span>
                <span className={pageStyles.muted}>
                  {model.isYours ? 'As you typed it. ' : ''}
                  {formatPrices(model.prices)}
                </span>
                <button
                  aria-label={`Change ${model.name}`}
                  className={pageStyles.button}
                  onClick={() => {
                    setOpen({ model });
                  }}
                  type="button"
                >
                  Change
                </button>
              </li>
            ),
          )}
        </ul>
        {open !== null && open.model === null ? (
          <OwnModelForm model={null} onClose={close} provider={provider} />
        ) : (
          <button
            aria-label={`Add a model to ${provider.name}`}
            className={pageStyles.button}
            onClick={() => {
              setOpen({ model: null });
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
