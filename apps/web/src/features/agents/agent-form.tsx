import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { Press } from '../../system/act/types.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentFields } from './agent-fields.tsx';
import type { AgentValues } from './types.ts';

interface AgentFormProps {
  readonly agentID?: string;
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
    <ConfirmationDialog
      heading={props.label}
      {...(props.fields === 'clone' ? {} : { size: 'form' as const })}
      onDismiss={
        saving.isPending && saving.press.state !== 'waiting-for-tap' ? null : props.onCancel
      }
    >
      <form
        aria-label={props.label}
        className={css({
          minWidth: '0',
          gridTemplateColumns: 'minmax(0,1fr)',
          display: 'grid',
          gap: '5',
          '& input, & select, & textarea': { scrollMarginBottom: '6rem' },
          width: 'full',
          '& fieldset': { gap: '16px', minWidth: '0' },
          '& input:not([type=checkbox]):not([type=search]), & textarea, & select': {
            backgroundColor: 'canvas',
          },
        })}
        onSubmit={(event) => {
          event.preventDefault();

          if (isSendable && !saving.isPending) {
            props.onSubmit(values);
          }
        }}
      >
        <fieldset
          className={pageStyles.stack}
          disabled={saving.isPending || saving.waitsForApproval}
        >
          <AgentFields
            agentID={props.agentID}
            fields={props.fields}
            onChange={(change) => {
              setTyped((current) => ({ ...current, ...change }));
            }}
            values={values}
          />
          {props.children}
        </fieldset>
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '2',
            position: 'sticky',
            bottom: '0',
            backgroundColor: 'bg.card',
            zIndex: '1',
            '& p': { flexBasis: 'full', textStyle: 'note', maxHeight: '20dvh', overflowY: 'auto' },
            paddingBlock: '3',
            borderTopWidth: '1px',
            borderColor: 'border.hairline',
          })}
        >
          <Pressable
            kind="sky"
            size="medium"
            label={props.submitLabel}
            disabled={!isSendable || saving.isPending}
            type="submit"
          />
          <Pressable
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={saving.isPending && saving.press.state !== 'waiting-for-tap'}
            onClick={props.onCancel}
            type="button"
          />
          <PressWait press={saving.press} />
          {saving.waitsForApproval ? (
            <p role="status">Open Approvals to review this request.</p>
          ) : null}
          {saving.error === null ? null : (
            <p role="alert">{describePressError(props.failure, saving.error)}</p>
          )}
        </div>
      </form>
    </ConfirmationDialog>
  );
}
