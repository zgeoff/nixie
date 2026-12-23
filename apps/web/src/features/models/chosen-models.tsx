import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import { RoleForm } from './role-form.tsx';
import type { ModelsRead } from './types.ts';

export interface ChosenModelsProps {
  readonly models: ModelsRead;
}

// What the conversation, tasks and small requests run on.
export function ChosenModels(props: ChosenModelsProps): ReactNode {
  const models = props.models;
  const taskModels = Object.entries(models.taskModels);

  return (
    <section aria-labelledby="models-chosen" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="models-chosen">
        What runs on them
      </h2>
      <p className={pageStyles.muted}>A new choice counts from the next turn.</p>
      <RoleForm label="Conversation" none={null} models={models} role="conversation" />
      <RoleForm label="Tasks" none="The same as the conversation" models={models} role="task" />
      <RoleForm label="Small requests" none="Off" models={models} role="small" />
      {taskModels.length === 0 ? null : (
        <>
          <h3>Models that a task can ask for</h3>
          <ul aria-label="Models that a task can ask for" className={pageStyles.list}>
            {taskModels.map(([name, model]) => {
              const shown = findShownModel(models.providers, model.choice);

              return (
                <li className={pageStyles.row} key={name}>
                  <span>
                    {name}: {shown?.model.name ?? model.choice.model}
                  </span>
                  <span className={pageStyles.muted}>
                    {model.about}{' '}
                    {model.asksFirst ? 'nixie asks you before a task starts on it. ' : ''}
                    {formatPrices(shown?.model.prices ?? null)}
                  </span>
                  {model.waiting === null ? null : <span role="alert">{model.waiting}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
