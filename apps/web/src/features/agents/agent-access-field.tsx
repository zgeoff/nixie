import type { ReactNode } from 'react';
import { use, useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AccessChecklist } from './access-checklist.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import { AgentTools } from './agent-tools.tsx';
import { CustomPlace } from './custom-place.tsx';
import { parseAgentSelection } from './parse-agent-selection.ts';
import { parseToolNames } from './parse-tool-names.ts';
import { useAgentSource } from './use-agent-source.ts';

const fields = {
  tools: {
    label: 'Tools',
    source: 'This agent gets every tool, with each one nixie gains later.',
    none: 'No tools.',
    choice: 'New tools stay out until you select them.',
    placeholder: 'notebook_read',
  },
  accounts: {
    label: 'Connected accounts',
    source: 'All connected accounts, subject to your rules.',
    none: 'No connected accounts.',
    choice: 'Only selected accounts.',
    placeholder: 'studio@prints.example',
  },
  skills: {
    label: 'Skills',
    source: 'All enabled skills.',
    none: 'No skills.',
    choice: 'A selected skill still needs to be on.',
    placeholder: 'proofreading',
  },
  places: {
    label: 'Places',
    source: 'Your rules apply to every place.',
    none: 'Every external place needs approval or a rule.',
    choice: 'Outside this list, an action needs approval or a rule.',
    placeholder: 'host nursery.example',
  },
} as const;

interface AgentAccessFieldProps {
  readonly name: keyof typeof fields;
  readonly value: string | undefined;
  readonly onChange: (value: string | undefined) => void;
}

const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  alignItems: 'center',
  columnGap: '3',
  rowGap: '1',
  textStyle: 'menuGroup',
  '& select': { fontFamily: 'words', fontWeight: 'normal', minWidth: '8.25rem' },
  '& p': { gridColumn: '1 / -1', textStyle: 'note', color: 'text.muted' },
});

export function AgentAccessField(props: AgentAccessFieldProps): ReactNode {
  const [kept, setKept] = useState('');
  const [isChoosing, setChoosing] = useState(false);
  const hint = useId();
  const field = fields[props.name];
  const empty = props.value === '' && !isChoosing;
  const explicit = empty ? 'none' : 'choose';
  const mode = props.value === undefined ? 'default' : explicit;
  const description = props.value === undefined ? field.source : field.none;
  const selected = mode === 'choose';

  const count =
    props.name === 'tools'
      ? parseToolNames(props.value ?? '').length
      : parseAgentSelection(props.value ?? '').length;

  return (
    <div
      className={css({
        minWidth: '0',
        display: 'grid',
        gap: '3',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        paddingTop: '3',
      })}
    >
      <label className={row}>
        <span>{field.label}</span>
        <select
          aria-label={`${field.label} access`}
          aria-describedby={hint}
          value={mode}
          onChange={(event) => {
            const next = event.target.value;

            if (selected && props.value !== undefined) {
              setKept(props.value);
            }

            setChoosing(next === 'choose');

            const custom = next === 'choose' ? kept : '';
            const value = next === 'default' ? undefined : custom;

            props.onChange(value);
          }}
        >
          <option value="default">Default</option>
          <option value="choose">{selected ? `Selected (${count})` : 'Choose…'}</option>
          <option value="none">None</option>
        </select>
        <p id={hint}>{selected && count > 0 ? field.choice : description}</p>
      </label>
      {selected && props.value !== undefined ? (
        <Choices
          name={props.name}
          value={props.value}
          onChange={(value) => {
            setChoosing(true);

            props.onChange(value);
          }}
        />
      ) : null}
    </div>
  );
}

type ChoicesProps = AgentAccessFieldProps & { readonly value: string };

function Choices(props: ChoicesProps): ReactNode {
  const directory = use(AgentDirectoryContext);
  const source = props.name === 'tools' ? undefined : directory.sources[props.name];
  const read = useAgentSource(source);
  const field = fields[props.name];

  if (props.name === 'tools' && directory.tools !== undefined) {
    return <AgentTools tools={directory.tools} value={props.value} onChange={props.onChange} />;
  }

  if (!read.installed) {
    return (
      <label className={pageStyles.stack}>
        {field.label}
        <textarea
          aria-label={field.label}
          rows={3}
          placeholder={field.placeholder}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.currentTarget.value);
          }}
        />
        <span className={pageStyles.muted}>One per line. Leave blank for none.</span>
      </label>
    );
  }

  const selected = parseAgentSelection(props.value);
  const query = read.query;

  return (
    <>
      {query.isPending ? <p role="status">Loading choices…</p> : null}
      {query.isError ? (
        <div className={pageStyles.actions} role="alert">
          {describeRequestError(query.error)}
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              void query.refetch();
            }}
          />
        </div>
      ) : null}
      <AccessChecklist
        label={`Find ${field.label.toLowerCase()}`}
        choices={query.isSuccess ? (query.data ?? []) : []}
        selected={selected}
        hasList={query.isSuccess}
        onChange={props.onChange}
      />
      {props.name === 'places' ? (
        <CustomPlace selected={selected} onChange={props.onChange} />
      ) : null}
    </>
  );
}
