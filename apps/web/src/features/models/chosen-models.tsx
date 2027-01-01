import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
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
          Changes apply from the next turn. Prices are per million tokens. If you pay for a plan,
          these are list prices.
        </p>
        <div
          className={css({
            display: 'grid',
            alignItems: 'start',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,21rem),1fr))',
            gap: '5',
          })}
        >
          <RoleForm label="Conversation" none={null} models={models} role="conversation" />
          <RoleForm label="Small requests" none="Off" models={models} role="small" />
        </div>
      </section>
      <NamedModels
        addLabel="Add a model for agents"
        heading="Models that agents can choose"
        models={models}
      />
    </>
  );
}
