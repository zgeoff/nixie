import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NamedModels } from './named-models.tsx';
import { RoleForm } from './role-form.tsx';
import type { ModelsRead } from './types.ts';

export interface ChosenModelsProps {
  readonly models: ModelsRead;
}

// What the conversation and small requests run on.
export function ChosenModels(props: ChosenModelsProps): ReactNode {
  const models = props.models;

  return (
    <>
      <section aria-labelledby="models-chosen" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading} id="models-chosen">
          Default models
        </h2>
        <p className={pageStyles.muted}>
          Agents use your changes on their next reply. For plans, you’ll see list prices.
        </p>
        <RoleForm label="Conversation" none={null} models={models} role="conversation" />
        <RoleForm label="Working updates" none="Off" models={models} role="small" />
      </section>
      <NamedModels models={models} />
    </>
  );
}
