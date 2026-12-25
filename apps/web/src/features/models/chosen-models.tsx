import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { RoleForm } from './role-form.tsx';
import { TaskModelForm } from './task-model-form.tsx';
import { TaskModelRow } from './task-model-row.tsx';
import type { ModelsRead } from './types.ts';

export interface ChosenModelsProps {
  readonly models: ModelsRead;
}

// What the conversation, tasks and small requests run on.
export function ChosenModels(props: ChosenModelsProps): ReactNode {
  const models = props.models;
  const [isAdding, setAdding] = useState(false);

  return (
    <section aria-labelledby="models-chosen" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="models-chosen">
        What runs on them
      </h2>
      <p className={pageStyles.muted}>A new choice counts from the next turn.</p>
      <RoleForm label="Conversation" none={null} models={models} role="conversation" />
      <RoleForm label="Tasks" none="The same as the conversation" models={models} role="task" />
      <RoleForm label="Small requests" none="Off" models={models} role="small" />
      <h3>Models that a task can ask for</h3>
      <ul aria-label="Models that a task can ask for" className={pageStyles.list}>
        {Object.entries(models.taskModels).map(([name, model]) => (
          <TaskModelRow key={name} model={model} models={models} name={name} />
        ))}
      </ul>
      {isAdding ? (
        <TaskModelForm
          models={models}
          named={null}
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setAdding(true);
          }}
          type="button"
        >
          Add a model for tasks
        </button>
      )}
    </section>
  );
}
