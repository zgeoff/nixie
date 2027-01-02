import {
  Badge,
  ConfirmDialog,
  Empty,
  List,
  Pressable,
  Row,
  SearchField,
  SearchToolbar,
  Section,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { OwnModelForm } from './own-model-form.tsx';
import { PressFeedback } from './press-feedback.tsx';
import type { ShownModel, ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface OfferedModelsProps {
  readonly provider: ShownProvider;
}

// What a provider offers and what it costs, with the form that adds a model the list lacks.
export function OfferedModels(props: OfferedModelsProps): ReactNode {
  const provider = props.provider;
  const [isAdding, setIsAdding] = useState(false);
  const [removed, setRemoved] = useState<ShownModel | null>(null);
  const [query, setQuery] = useState('');
  const addRef = useRef<HTMLButtonElement>(null);
  const words = query.trim().toLowerCase();

  const models = provider.models.filter(
    (model) => model.name.toLowerCase().includes(words) || model.id.toLowerCase().includes(words),
  );

  const closeRemoval = () => {
    setRemoved(null);
  };

  const removing = useModelsChange('models.set-model', provider, closeRemoval);

  return (
    <Section
      actions={
        <Pressable
          aria-label={`Add a model to ${provider.name}`}
          icon="add"
          kind="plain"
          label="Add a model"
          onClick={() => {
            setIsAdding(true);
          }}
          ref={addRef}
          size="small"
        />
      }
      detail={
        provider.pricesFrom === null
          ? 'Dollars per million tokens'
          : `Dollars per million tokens, as listed on ${provider.pricesFrom}`
      }
      title="Models"
    >
      {provider.models.length > 1 ? (
        <SearchToolbar
          isSticky
          search={
            <SearchField
              label={`Find a model at ${provider.name}`}
              onSearch={setQuery}
              placeholder="Find by name or ID"
              words={query}
            />
          }
        />
      ) : null}
      {models.length === 0 ? <Empty isSearch>No matching models.</Empty> : null}
      <List aria-label="Models" density="compact">
        {models.map((model) => (
          <Row
            aria-label={model.name}
            end={
              <>
                <span>
                  {model.prices === null
                    ? 'Price unknown'
                    : `$${String(model.prices.input)} in · $${String(model.prices.output)} out`}
                </span>
                {model.isYours ? (
                  <Pressable
                    aria-label={`Remove ${model.name}`}
                    kind="plain"
                    label="Remove"
                    onClick={() => {
                      removing.reset();

                      setRemoved(model);
                    }}
                    size="small"
                  />
                ) : null}
              </>
            }
            facts={
              <>
                {model.name === model.id ? null : <p>{model.id}</p>}
                <p>{model.contextWindow.toLocaleString('en-US')} tokens of context</p>
              </>
            }
            key={model.id}
            mark={model.isYours ? <Badge tone="plain">Added by you</Badge> : null}
            title={model.name}
          />
        ))}
      </List>
      {isAdding ? (
        <OwnModelForm
          onClose={() => {
            setIsAdding(false);
          }}
          provider={provider}
        />
      ) : null}
      {removed === null ? null : (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove"
          heading={`Remove ${removed.name}?`}
          isDisabled={removing.isPending}
          isPending={removing.isBusy}
          onCancel={closeRemoval}
          onConfirm={() => {
            removing.mutate({ provider: provider.id, id: removed.id, model: null });
          }}
          returnFocusTo={addRef}
          status={
            <PressFeedback error={removing.error} press={removing.press} waiting="Removing it">
              The model was not removed.
            </PressFeedback>
          }
        >
          nixie forgets its size and prices. Whatever runs on it needs another model.
        </ConfirmDialog>
      )}
    </Section>
  );
}
