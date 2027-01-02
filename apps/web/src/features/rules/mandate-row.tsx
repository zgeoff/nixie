import { ActionMenu, Badge, List, Row } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressLink } from '../../system/links/press-link.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { MandateView } from './collect-mandate-views.ts';
import { EndMandateDialog } from './end-mandate-dialog.tsx';
import { formatMandateState } from './format-mandate-state.ts';
import { RuleSummary } from './rule-summary.tsx';
import { RuleWordsText } from './rule-words-text.tsx';

export interface MandateRowProps {
  readonly view: MandateView;
  readonly isCurrent?: boolean;
  readonly onEnded?: (kept: readonly string[]) => void;
}

export function MandateRow(props: MandateRowProps): ReactNode {
  const rules = props.view.rules;
  const mandate = props.view.mandate;
  const isPending = mandate.state === 'pending';
  const title = mandate.title ?? 'A mandate whose title you forgot';
  const isLate = useCatchingUp('rules.list-standing');
  const [isEnding, setEnding] = useState(false);
  const isOff = props.isCurrent !== true || isLate;

  return (
    <Row
      aria-label={title}
      end={
        <>
          {isPending ? (
            <PressLink kind="pink" label="Answer in Approvals" size="small" to="/approvals" />
          ) : null}
          {mandate.state === 'active' && mandate.mandate !== null ? (
            <ActionMenu
              items={[
                {
                  label: 'End now',
                  disabled: isOff,
                  onSelect: () => {
                    setEnding(true);
                  },
                },
              ]}
              label={`Actions for ${title}`}
            />
          ) : null}
        </>
      }
      facts={
        mandate.expiresAtMs === null ? null : (
          <>
            {mandate.state === 'expired' ? 'Ended ' : 'Scheduled end '}
            <ShownTime atMs={mandate.expiresAtMs} />
          </>
        )
      }
      mark={<Badge tone={isPending ? 'pink' : 'plain'}>{formatMandateState(mandate.state)}</Badge>}
      title={title}
      titleLevel={3}
    >
      <List density="compact">
        {rules.length > 0
          ? rules.map((rule) => <RuleSummary key={rule.rule} rule={rule} />)
          : mandate.rules.map((words, index) => (
              <li key={index}>
                <RuleWordsText words={words} />
              </li>
            ))}
      </List>
      {isEnding && mandate.mandate !== null ? (
        <EndMandateDialog
          isOff={isOff}
          mandate={mandate.mandate}
          onClose={() => {
            setEnding(false);
          }}
          onEnded={props.onEnded}
          title={title}
        />
      ) : null}
    </Row>
  );
}
