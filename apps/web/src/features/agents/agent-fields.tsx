import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { ThreadModelPicker } from '../../system/modules/thread-model-picker.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentAccessField } from './agent-access-field.tsx';
import type { AgentValues } from './types.ts';

const field = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  padding: '2',
  width: 'full',
});

const label = css({ display: 'flex', flexDirection: 'column', fontSize: 'sm', gap: '1' });

const accessFields = [
  {
    name: 'accounts',
    label: 'Connected accounts',
    instruction: 'Enter one address or account ID per line. Leave the list empty for no accounts.',
  },
  {
    name: 'skills',
    label: 'Skills',
    instruction: 'Enter one exact skill name per line. Leave the list empty for no skills.',
  },
  {
    name: 'places',
    label: 'Places',
    instruction:
      'Enter one place per line, such as address orders@prints.example. Outside this list, an action needs your approval or a rule that covers it.',
  },
] as const;

export interface AgentFieldsProps {
  // the agent you edit, or undefined for a new one
  readonly agentID?: string | undefined;
  readonly availableTools: readonly string[];
  readonly base: AgentValues;
  readonly fields: 'create' | 'edit' | 'clone';
  readonly values: AgentValues;
  readonly onChange: (change: Partial<AgentValues>) => void;
}

export function AgentFields(props: AgentFieldsProps): ReactNode {
  const values = props.values;
  const memoryHintID = useId();

  const name = (
    <label className={label}>
      Name
      <input
        className={field}
        onChange={(event) => {
          props.onChange({ name: event.target.value });
        }}
        required
        type="text"
        value={values.name}
      />
    </label>
  );

  if (props.fields === 'clone') {
    return name;
  }

  return (
    <>
      {name}
      {props.fields === 'create' ? <PromptFields {...props} /> : null}
      <ThreadModelPicker
        agentID={props.agentID}
        emptyLabel="The usual model"
        fallback={<ModelNameField {...props} />}
        label="Preferred model"
        model={values.model}
        onChange={(model) => {
          props.onChange({ model });
        }}
      />
      <label className={pageStyles.check}>
        <input
          aria-describedby={memoryHintID}
          checked={values.memory}
          onChange={(event) => {
            props.onChange({ memory: event.target.checked });
          }}
          type="checkbox"
        />
        Shared memory
      </label>
      <p className={pageStyles.muted} id={memoryHintID}>
        Turn this off to keep this agent from reading or writing shared memory, and from the tools
        that need it.
      </p>
      <AgentAccessField
        hasSavedSelection={false}
        instruction="Enter one tool name per line, such as notebook_read. Leave the list empty for no tools, or uncheck Choose tools for every tool."
        label="Tools"
        onChange={(tools) => {
          props.onChange({ tools });
        }}
        saved={props.base.tools}
        usual="This agent gets every tool, with each one nixie gains later."
        value={values.tools}
      />
      {props.availableTools.length === 0 ? null : (
        <details>
          <summary>Tools on the first agent</summary>
          <p className={pageStyles.muted}>{props.availableTools.join(', ')}</p>
        </details>
      )}
      {accessFields.map((access) => (
        <AgentAccessField
          hasSavedSelection={props.base[access.name] !== undefined}
          instruction={access.instruction}
          key={access.name}
          label={access.label}
          onChange={(value) => {
            props.onChange({ [access.name]: value });
          }}
          usual="Leave unchecked to keep the usual access."
          value={values[access.name]}
        />
      ))}
    </>
  );
}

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
          value={props.values.instructions}
        />
      </label>
    </>
  );
}

// Takes a model by name in a build that has no list of models to pick from.
function ModelNameField(props: AgentFieldsProps): ReactNode {
  const hintID = useId();

  return (
    <>
      <label className={label}>
        Preferred model
        <input
          aria-describedby={hintID}
          className={field}
          onChange={(event) => {
            props.onChange({ model: event.target.value });
          }}
          placeholder="The usual model"
          type="text"
          value={props.values.model}
        />
      </label>
      <p className={pageStyles.muted} id={hintID}>
        Enter a configured model name, or leave this blank to use the usual model.
      </p>
    </>
  );
}
