import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { MandateView } from './collect-mandate-views.ts';
import { formatMandateState } from './format-mandate-state.ts';
import { RuleSummary } from './rule-summary.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import { useNamedRules } from './use-rule-name.ts';

export interface MandateRowProps {
  readonly view: MandateView;
  readonly isCurrent?: boolean;
  readonly onEnded?: (kept: readonly string[]) => void;
}

const nested = css({
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
  paddingInline: '14px',
  paddingBlock: '6px',
  gap: '8px',
  '& > li:last-child': { borderBottomWidth: '0' },
  display: 'flex',
  flexDirection: 'column',
  listStyleType: 'none',
});

export function MandateRow(props: MandateRowProps): ReactNode {
  const rules = useNamedRules(props.view.rules);
  const mandate = props.view.mandate;
  const title = mandate.title ?? 'A mandate whose title you forgot';

  return (
    <li aria-label={title} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <strong className={css({ textStyle: 'panelTitle' })}>{title}</strong>
        <div className={pageStyles.actions}>
          <span className={pageStyles.muted}>
            {formatMandateState(mandate.state)}
            {mandate.expiresAtMs === null ? null : (
              <>
                {mandate.state === 'expired' ? ' · ended ' : ' · scheduled end '}
                <ShownTime atMs={mandate.expiresAtMs} />
              </>
            )}
          </span>
          {mandate.state === 'active' && mandate.mandate !== null ? (
            <EndMandate
              mandate={mandate.mandate}
              title={title}
              isCurrent={props.isCurrent === true}
              onEnded={props.onEnded}
            />
          ) : null}
        </div>
      </div>
      <ul className={nested}>
        {rules.length > 0
          ? rules.map((item) => <RuleSummary key={item.rule.rule} {...item} />)
          : mandate.rules.map((words, index) => (
              <li key={index}>
                <RuleWordsText words={words} />
              </li>
            ))}
      </ul>
      {mandate.state === 'pending' ? (
        <Link className={pageStyles.link} to="/approvals">
          Answer in Approvals
        </Link>
      ) : null}
    </li>
  );
}

interface EndMandateProps {
  readonly mandate: string;
  readonly title: string;
  readonly isCurrent: boolean;
  readonly onEnded: MandateRowProps['onEnded'];
}

function EndMandate(props: EndMandateProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('rules.end-mandate', props.mandate);
  const late = useCatchingUp('rules.list-standing');
  const [asked, setAsked] = useState(false);

  const close = () => {
    setAsked(false);
  };

  const end = useMutation({
    onSuccess: (result) => {
      props.onEnded?.(result.kept);
      close();
    },
    mutationFn: () => runForValue(press, { mandate: props.mandate }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list-standing') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      ]),
  });

  const disabled = !props.isCurrent || late || end.isPending;

  return (
    <>
      <ActionMenu
        label={`Actions for ${props.title}`}
        items={[
          {
            label: 'End now',
            disabled,
            onSelect: () => {
              end.reset();

              setAsked(true);
            },
          },
        ]}
      />
      {asked ? (
        <ConfirmationDialog heading="End this mandate?" onDismiss={end.isPending ? null : close}>
          <p>
            Ending “{props.title}” retires its unchanged rules. Rules changed since it started or
            that nixie can’t read stay in force.
          </p>
          <ConfirmButtons
            confirmLabel="End mandate"
            cancelLabel="Keep"
            pending={end.isPending}
            disabled={disabled}
            onCancel={close}
            onConfirm={() => {
              end.mutate();
            }}
          />
          <PressWait press={press} />
          {end.isError ? <p role="alert">{describeEndError(end.error)}</p> : null}
        </ConfirmationDialog>
      ) : null}
    </>
  );
}

function describeEndError(error: unknown): string {
  return match(readRefusalCode(error))
    .with('ended', () => 'This mandate has already ended.')
    .with('missing', () => 'nixie has no such mandate any more.')
    .otherwise(() => describePressError('The mandate did not end.', error));
}
