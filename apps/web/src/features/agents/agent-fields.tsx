import { FieldGrid, Section, TextArea, TextField, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { use } from 'react';
import { ThreadModelPicker } from '../../system/modules/thread-model-picker.tsx';
import { AgentAccessField } from './agent-access-field.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import type { AgentValues } from './types.ts';

const accessFields = ['tools', 'accounts', 'skills', 'places'] as const;

interface AgentFieldsProps {
  // the agent you edit, or undefined for a new one
  readonly agentID?: string | undefined;
  readonly fields: 'create' | 'edit' | 'clone';
  readonly values: AgentValues;
  readonly onChange: (change: Partial<AgentValues>) => void;
}

export function AgentFields(props: AgentFieldsProps): ReactNode {
  const values = props.values;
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
      {name}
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
      {props.fields === 'create' ? (
        <FieldGrid>
          <TextArea
            label="Persona"
            onChange={(event) => {
              props.onChange({ persona: event.target.value });
            }}
            placeholder="A patient gardener who gives practical advice."
            rows={3}
            value={values.persona}
          />
          <TextArea
            label="Instructions"
            onChange={(event) => {
              props.onChange({ instructions: event.target.value });
            }}
            placeholder="Check the planting calendar before suggesting what to sow."
            rows={3}
            value={values.instructions}
          />
        </FieldGrid>
      ) : null}
      <TickRow
        detail="Show memories automatically. If you turn this off, the agent can still use any memory tools you allow."
        isTicked={values.memory}
        label="Memory"
        onTick={(memory) => {
          props.onChange({ memory });
        }}
      />
      <Section level={3} size="group" title="Access">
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
      </Section>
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
