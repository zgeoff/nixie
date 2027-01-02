import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import type { ThreadAgent } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { NamedModelForm } from './named-model-form.tsx';
import { NamedModelRow } from './named-model-row.tsx';
import type { ModelsRead } from './types.ts';

interface NamedModelsProps {
  readonly models: ModelsRead;
}

export function NamedModels(props: NamedModelsProps): ReactNode {
  const [isAdding, setAdding] = useState(false);
  const headingID = useId();
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const agents: ThreadAgent[] = [];

  // This app's installed modules stay in the same order while it runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      agents.push(...(module.useThreadAgents().agents ?? []));
    }
  }

  const entries = Object.entries(props.models.agentModels);

  const matches = entries
    .map(([name, model]) => {
      const shown = findShownModel(props.models.providers, model.choice);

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
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading} id={headingID}>
          Agent and thread models
        </h2>
        <Pressable
          kind="sky"
          icon="add"
          size="small"
          label="Add a model for agents"
          onClick={() => {
            setAdding(true);
          }}
        />
      </div>
      <p className={pageStyles.muted}>
        Give a model a name, then choose it in an agent’s settings or for one thread. A thread’s
        choice takes priority.
      </p>
      {isAdding ? (
        <NamedModelForm
          models={props.models}
          named={null}
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : null}
      {entries.length > 1 || search !== '' ? (
        <SearchField
          label="Find a model"
          placeholder="Search by model, provider or agent"
          words={search}
          onSearch={setSearch}
        />
      ) : null}
      {matches.length === 0 && words !== '' ? (
        <p role="status">No models match your search.</p>
      ) : null}
      {matches.length > 0 ? (
        <ul aria-labelledby={headingID} className={pageStyles.list}>
          {matches.map((item) => (
            <NamedModelRow
              key={item.name}
              model={item.model}
              models={props.models}
              name={item.name}
              preferred={item.preferred}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
