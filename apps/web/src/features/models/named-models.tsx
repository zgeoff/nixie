import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NamedModelForm } from './named-model-form.tsx';
import { NamedModelRow } from './named-model-row.tsx';
import type { ModelsRead, NamedModelsField } from './types.ts';

interface NamedModelsProps {
  readonly addLabel: string;
  readonly field: NamedModelsField;
  readonly heading: string;
  readonly models: ModelsRead;
}

export function NamedModels(props: NamedModelsProps): ReactNode {
  const [isAdding, setAdding] = useState(false);
  const headingID = useId();

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <h3 id={headingID}>{props.heading}</h3>
      <ul aria-labelledby={headingID} className={pageStyles.list}>
        {Object.entries(props.models[props.field]).map(([name, model]) => (
          <NamedModelRow
            key={name}
            addLabel={props.addLabel}
            field={props.field}
            model={model}
            models={props.models}
            name={name}
          />
        ))}
      </ul>
      {isAdding ? (
        <NamedModelForm
          addLabel={props.addLabel}
          field={props.field}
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
