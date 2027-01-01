import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { OwnModelForm } from './own-model-form.tsx';
import type { ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface OfferedModelsProps {
  readonly provider: ShownProvider;
}

// What a provider offers and what it costs, with the form that adds a model the list lacks.
export function OfferedModels(props: OfferedModelsProps): ReactNode {
  const provider = props.provider;
  const [form, setForm] = useState<'initial' | 'open' | 'closed'>('initial');
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (form === 'closed' && document.activeElement === document.body) {
      trigger.current?.focus();
    }
  }, [form]);

  const filter = query.trim().toLowerCase();

  const models = provider.models.filter(
    (model) => model.name.toLowerCase().includes(filter) || model.id.toLowerCase().includes(filter),
  );

  const count = provider.models.length;
  const removing = useModelsChange('models.set-model', provider, () => {});
  const unpriced = models.filter((model) => model.prices === null).length;

  return (
    <Disclosure label="Models and prices" detail={count === 1 ? '1 model' : `${count} models`}>
      <div className={pageStyles.stack}>
        {form === 'open' ? (
          <OwnModelForm
            onClose={() => {
              setForm('closed');
            }}
            provider={provider}
          />
        ) : null}
        <div
          className={css({
            display: 'flex',
            '&:empty': { display: 'none' },
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '3',
            '& > div': { flex: '1 1 16rem' },
          })}
        >
          {count > 1 || query !== '' ? (
            <SearchField
              label={`Find a model at ${provider.name}`}
              placeholder="Find by name or ID"
              words={query}
              onSearch={setQuery}
            />
          ) : null}
          {form === 'open' ? null : (
            <Pressable
              ref={trigger}
              aria-label={`Add a model to ${provider.name}`}
              kind="plain"
              size="small"
              icon="add"
              label="Add a model"
              onClick={() => {
                setForm('open');
              }}
            />
          )}
        </div>
        {provider.pricesFrom === null ? null : (
          <p className={pageStyles.muted}>
            Prices listed on {provider.pricesFrom} may have changed.
          </p>
        )}
        {models.length === 0 ? (
          <p role="status">No matching models.</p>
        ) : (
          <table
            className={css({
              width: 'full',
              tableLayout: 'fixed',
              _phone: { fontSize: 'sm' },
              textAlign: 'end',
              fontVariantNumeric: 'tabular-nums',
              '& th, & td': {
                paddingBlock: '2',
                borderBottomWidth: '1px',
                borderColor: 'border.hairline',
                verticalAlign: 'top',
                textAlign: 'end',
              },
              '& th:first-child': { textAlign: 'start', width: '50%', paddingInlineEnd: '2' },
            })}
          >
            <caption className={css({ textAlign: 'start', textStyle: 'noteStrong' })}>
              Dollars per million tokens
              {unpriced > 0 ? (
                <span className={pageStyles.muted}>
                  {' '}
                  ({unpriced} {unpriced === 1 ? 'price' : 'prices'} unknown)
                </span>
              ) : null}
            </caption>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Input</th>
                <th scope="col">Output</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model) => (
                <tr key={model.id}>
                  <th scope="row">
                    <div
                      className={css({
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1',
                        fontWeight: 'normal',
                      })}
                    >
                      <strong>{model.name}</strong>
                      {model.name === model.id ? null : (
                        <span className={pageStyles.muted}>{model.id}</span>
                      )}
                      <span className={pageStyles.muted}>
                        Context window{' '}
                        <span>{model.contextWindow.toLocaleString('en-US')} tokens</span>
                      </span>
                      {model.isYours ? (
                        <>
                          <span className={pageStyles.muted}>Added by you</span>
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
                        </>
                      ) : null}
                    </div>
                  </th>
                  {model.prices === null ? (
                    <td colSpan={2} className={pageStyles.muted}>
                      Unknown
                    </td>
                  ) : (
                    <>
                      <td>${model.prices.input}</td>
                      <td>${model.prices.output}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <PressWait press={removing.press} />
        {removing.isError ? (
          <p role="alert">{describePressError('The model was not removed.', removing.error)}</p>
        ) : null}
      </div>
    </Disclosure>
  );
}
