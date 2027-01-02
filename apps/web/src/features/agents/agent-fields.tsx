import type { ReactNode } from 'react';
import { use, useId } from 'react';
import { css } from '../../styled-system/css';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { ThreadModelPicker } from '../../system/modules/thread-model-picker.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentAccessField } from './agent-access-field.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import type { AgentValues } from './types.ts';

const accessFields = ['tools', 'accounts', 'skills', 'places'] as const;

export interface AgentFieldsProps {
  // the agent you edit, or undefined for a new one
  readonly agentID?: string | undefined;
  readonly fields: 'create' | 'edit' | 'clone';
  readonly values: AgentValues;
  readonly onChange: (change: Partial<AgentValues>) => void;
}

const pair = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
  gap: '4',
});

export function AgentFields(props: AgentFieldsProps): ReactNode {
  const values = props.values;
  const memoryHintID = useId();
  const directory = use(AgentDirectoryContext);

  const name = (
    <TextField
      data-dialog-focus=""
      label="Name"
      placeholder="Garden planner"
      onChange={(event) => {
        props.onChange({ name: event.target.value });
      }}
      required
      type="text"
      value={values.name}
    />
  );

  if (props.fields === 'clone') {
    return name;
  }

  return (
    <>
      <div className={pair}>
        {name}
        <div
          className={css({
            minWidth: '0',
            '& label': {
              alignItems: 'stretch',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              textStyle: 'menuGroup',
            },
            '& select': {
              width: 'full',
              minWidth: '0',
              textOverflow: 'ellipsis',
              fontWeight: 'normal',
            },
          })}
        >
          <ThreadModelPicker
            agentID={props.agentID}
            emptyLabel={directory.defaultModel}
            fallback={<ModelNameField {...props} />}
            label="Preferred model"
            model={values.model}
            onChange={(model) => {
              props.onChange({ model });
            }}
          />
        </div>
      </div>
      {props.fields === 'create' ? (
        <div className={pair}>
          <PromptFields {...props} />
        </div>
      ) : null}
      <div className={css({ display: 'grid', gap: '1' })}>
        <label
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '3',
            textStyle: 'menuGroup',
            minHeight: '11',
            cursor: 'pointer',
          })}
        >
          <TickBox
            label="Memory"
            aria-describedby={memoryHintID}
            isTicked={values.memory}
            onTick={(memory) => {
              props.onChange({ memory });
            }}
          />
          Memory
        </label>
        <p className={pageStyles.muted} id={memoryHintID}>
          Show memories automatically. If you turn this off, the agent can still use any memory
          tools you allow.
        </p>
      </div>
      <section
        className={css({
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          paddingTop: '4',
          display: 'grid',
          gap: '3',
          minWidth: '0',
          gridTemplateColumns: 'minmax(0, 1fr)',
        })}
      >
        <h3 className={pageStyles.subheading}>Access</h3>
        {accessFields.map((access) => (
          <AgentAccessField
            name={access}
            key={access}
            onChange={(value) => {
              props.onChange({ [access]: value });
            }}
            value={values[access]}
          />
        ))}
      </section>
    </>
  );
}

// Takes a model by name in a build that has no list of models to pick from.
function ModelNameField(props: AgentFieldsProps): ReactNode {
  return (
    <TextField
      label="Preferred model"
      hint="Leave blank to use the default."
      onChange={(event) => {
        props.onChange({ model: event.target.value });
      }}
      placeholder="Default"
      type="text"
      value={props.values.model}
    />
  );
}

const field = css({
  backgroundColor: 'surface',
  borderColor: 'border.slip',
  borderWidth: 'thin',
  borderRadius: 'panelField',
  textStyle: 'field',
  fontSize: '16px',
  paddingBlock: '11px',
  paddingInline: '14px',
  minWidth: '0',
  width: 'full',
});

const label = css({
  display: 'flex',
  flexDirection: 'column',
  textStyle: 'noteStrong',
  gap: '7px',
  minWidth: '0',
});

function PromptFields(props: AgentFieldsProps): ReactNode {
  return (
    <>
      <label className={label}>
        Persona
        <textarea
          className={field}
          onChange={(event) => {
            props.onChange({ persona: event.target.value });
          }}
          rows={3}
          placeholder="A patient gardener who gives practical advice."
          value={props.values.persona}
        />
      </label>
      <label className={label}>
        Instructions
        <textarea
          className={field}
          onChange={(event) => {
            props.onChange({ instructions: event.target.value });
          }}
          rows={3}
          placeholder="Check the planting calendar before suggesting what to sow."
          value={props.values.instructions}
        />
      </label>
    </>
  );
}
