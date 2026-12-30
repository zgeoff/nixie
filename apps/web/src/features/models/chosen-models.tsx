import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NamedModels } from './named-models.tsx';
import { RoleForm } from './role-form.tsx';
import type { ModelsRead } from './types.ts';

export interface ChosenModelsProps {
  readonly models: ModelsRead;
}

// What the conversation, tasks and small requests run on.
export function ChosenModels(props: ChosenModelsProps): ReactNode {
  const models = props.models;

  return (
    <section aria-labelledby="models-chosen" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="models-chosen">
        What runs on them
      </h2>
      <p className={pageStyles.muted}>A new choice counts from the next turn.</p>
      <RoleForm label="Conversation" none={null} models={models} role="conversation" />
      <RoleForm label="Tasks" none="The same as the conversation" models={models} role="task" />
      <RoleForm label="Small requests" none="Off" models={models} role="small" />
      <NamedModels
        addLabel="Add a model for agents"
        field="agentModels"
        heading="Models that agents can choose"
        models={models}
      />
      <NamedModels
        addLabel="Add a model for tasks"
        field="taskModels"
        heading="Models that a task can ask for"
        models={models}
      />
    </section>
  );
}
