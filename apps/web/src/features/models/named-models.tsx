import {
  Empty,
  List,
  Pressable,
  SearchField,
  SearchToolbar,
  Section,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import type { ThreadAgent } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { findShownModel } from './find-shown-model.ts';
import { NamedModelForm } from './named-model-form.tsx';
import { NamedModelRow } from './named-model-row.tsx';
import type { ModelsRead } from './types.ts';

interface NamedModelsProps {
  readonly models: ModelsRead;
}

export function NamedModels(props: NamedModelsProps): ReactNode {
  const models = props.models;
  const [isAdding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const addRef = useRef<HTMLButtonElement>(null);
  const words = search.trim().toLowerCase();
  const agents: ThreadAgent[] = [];

  // This app's installed modules stay in the same order while it runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      agents.push(...(module.useThreadAgents().agents ?? []));
    }
  }

  const entries = Object.entries(models.agentModels);

  const matches = entries
    .map(([name, model]) => {
      const shown = findShownModel(models.providers, model.choice);

      const account = models.connections.find(
        (item) => item.connectionID === model.choice.connectionID,
      );

      const preferred = agents
        .filter((agent) => agent.state === 'active' && agent.model === name)
        .map((agent) => agent.name ?? 'Unnamed agent');

      const fields = [
        name,
        model.about,
        model.choice.model,
        model.choice.provider,
        shown?.model.name,
        shown?.provider.name,
        account?.label,
        ...preferred,
      ];

      return {
        name,
        model,
        preferred,
        matches: fields.some((field) => field?.toLowerCase().includes(words) === true),
      };
    })
    .filter((item) => item.matches)
    .toSorted((left, right) => left.name.localeCompare(right.name));

  return (
    <Section
      actions={
        <Pressable
          icon="add"
          kind="plain"
          label="Add a model for agents"
          onClick={() => {
            setAdding(true);
          }}
          ref={addRef}
          size="small"
        />
      }
      detail="Name a model, then choose it for an agent or for one thread. A thread’s choice wins."
      title="Agent and thread models"
    >
      {entries.length > 1 ? (
        <SearchToolbar
          isSticky
          search={
            <SearchField
              label="Find a model"
              onSearch={setSearch}
              placeholder="Search by model, account or agent"
              words={search}
            />
          }
        />
      ) : null}
      {entries.length === 0 ? <Empty>No named models yet.</Empty> : null}
      {entries.length > 0 && matches.length === 0 ? (
        <Empty isSearch>No models match your search.</Empty>
      ) : null}
      <List aria-label="Agent and thread models">
        {matches.map((item) => (
          <NamedModelRow
            addRef={addRef}
            key={item.name}
            model={item.model}
            models={models}
            name={item.name}
            preferred={item.preferred}
          />
        ))}
      </List>
      {isAdding ? (
        <NamedModelForm
          models={models}
          named={null}
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : null}
    </Section>
  );
}
