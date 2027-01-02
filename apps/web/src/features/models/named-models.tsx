import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NamedModelForm } from './named-model-form.tsx';
import { NamedModelRow } from './named-model-row.tsx';
import type { ModelsRead } from './types.ts';

interface NamedModelsProps {
  readonly addLabel: string;
  readonly heading: string;
  readonly models: ModelsRead;
}

export function NamedModels(props: NamedModelsProps): ReactNode {
  const [isAdding, setAdding] = useState(false);
  const headingID = useId();

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading} id={headingID}>
          {props.heading}
        </h2>
        {isAdding ? null : (
          <Pressable
            kind="plain"
            size="small"
            label={props.addLabel}
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>
      <p className={pageStyles.muted}>
        Give a model a name to use it for a particular agent or thread. If you change the model,
        every agent and thread using that name switches with it.
      </p>
      {isAdding ? (
        <NamedModelForm
          addLabel={props.addLabel}
          models={props.models}
          named={null}
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : null}
      {Object.keys(props.models.agentModels).length > 0 ? (
        <ul aria-labelledby={headingID} className={pageStyles.list}>
          {Object.entries(props.models.agentModels).map(([name, model]) => (
            <NamedModelRow
              key={name}
              addLabel={props.addLabel}
              model={model}
              models={props.models}
              name={name}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
