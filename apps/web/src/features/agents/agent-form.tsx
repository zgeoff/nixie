import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { Press } from '../../system/act/types.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentFields } from './agent-fields.tsx';
import type { AgentValues } from './types.ts';

interface AgentFormProps {
  readonly agentID?: string;
  readonly availableTools?: readonly string[];
  readonly label: string;
  readonly submitLabel: string;
  readonly base: AgentValues;
  readonly fields: 'create' | 'edit' | 'clone';
  readonly children?: ReactNode;
  readonly isSendable?: (values: AgentValues) => boolean;
  readonly onSubmit: (values: AgentValues) => void;
  readonly onCancel: () => void;
  readonly saving: {
    readonly press: Pick<Press<never>, 'state' | 'openSheet'>;
    readonly isPending: boolean;
    readonly waitsForApproval: boolean;
    readonly error: Error | null;
  };
  readonly failure: string;
}

export function AgentForm(props: AgentFormProps): ReactNode {
  const [typed, setTyped] = useState<Partial<AgentValues>>({});
  const values = { ...props.base, ...typed };
  const saving = props.saving;

  const isSendable =
    !saving.waitsForApproval && values.name.trim() !== '' && (props.isSendable?.(values) ?? true);

  return (
    <form
      aria-label={props.label}
      className={css({
        backgroundColor: 'surface',
        borderRadius: '2xl',
        display: 'grid',
        gap: '5',
        padding: { base: '4', md: '6' },
        width: 'full',
        '& fieldset': { gap: '3' },
        '& input:not([type=checkbox]), & textarea, & select': { backgroundColor: 'canvas' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        if (isSendable && !saving.isPending) {
          props.onSubmit(values);
        }
      }}
    >
      <h2 className={pageStyles.subheading}>{props.label}</h2>
      <fieldset className={pageStyles.stack} disabled={saving.isPending || saving.waitsForApproval}>
        <AgentFields
          agentID={props.agentID}
          availableTools={props.availableTools ?? []}
          base={props.base}
          fields={props.fields}
          onChange={(change) => {
            setTyped((current) => ({ ...current, ...change }));
          }}
          values={values}
        />
        {props.children}
      </fieldset>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={!isSendable || saving.isPending}
          type="submit"
        >
          {props.submitLabel}
        </button>
        <button
          className={pageStyles.button}
          disabled={saving.isPending && saving.press.state !== 'waiting-for-tap'}
          onClick={props.onCancel}
          type="button"
        >
          Cancel
        </button>
      </div>
      <PressWait press={saving.press} />
      {saving.waitsForApproval ? <p role="status">Open Approvals to review this request.</p> : null}
      {saving.error === null ? null : (
        <p role="alert">{describePressError(props.failure, saving.error)}</p>
      )}
    </form>
  );
}
