import type { ReactNode } from 'react';
import { useId, useState } from 'react';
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
      <h3 className={pageStyles.subheading} id={headingID}>
        {props.heading}
      </h3>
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
      {isAdding ? (
        <NamedModelForm
          addLabel={props.addLabel}
          models={props.models}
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
          {props.addLabel}
        </button>
      )}
    </section>
  );
}
