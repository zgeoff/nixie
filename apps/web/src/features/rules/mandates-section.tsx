import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import type { RuleGroups } from './collect-mandate-views.ts';
import { MandateForm } from './mandate-form.tsx';
import { MandateRow } from './mandate-row.tsx';
import type { StartedMandate } from './types.ts';

export interface MandatesSectionProps {
  readonly groups: RuleGroups;

  // false once a later read failed, so the mandates may be old
  readonly isCurrent: boolean;
}

// The mandates in force, a form that starts one, and the others folded away.
export function MandatesSection(props: MandatesSectionProps): ReactNode {
  const zone = useNixieZone();
  const [isOpen, setOpen] = useState(false);
  const [started, setStarted] = useState<StartedMandate | null>(null);
  const [kept, setKept] = useState<readonly string[]>([]);
  const others = props.groups.others;
  const hasEnded = others.some((view) => view.mandate.mandate === started?.mandate);

  return (
    <section
      aria-label="Mandates"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '10px',
        paddingBlock: '16px',
        borderBlockWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <h2
          className={css({
            display: 'inline-flex',
            gap: '10px',
            alignItems: 'center',
            textStyle: 'panelTitle',
          })}
        >
          <span
            aria-hidden="true"
            className={css({
              backgroundColor: 'bright.yellow',
              color: 'text.onBright',
              borderRadius: '10px',
              display: 'inline-grid',
              placeItems: 'center',
              width: '34px',
              height: '32px',
            })}
          >
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              fill="none"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
          </span>
          Mandates
        </h2>
        <Pressable
          aria-haspopup="dialog"
          kind="plain"
          size="small"
          label="Start a mandate"
          onClick={() => {
            setOpen(true);
            setStarted(null);
          }}
          type="button"
        />
      </div>
      {props.groups.inForce.length > 0 ? (
        <p className={pageStyles.muted}>
          Give nixie temporary permissions. You can end them early.
        </p>
      ) : null}
      {isOpen && zone === null ? <p role="status">Waiting for the time zone…</p> : null}
      {isOpen && zone !== null ? (
        <MandateForm
          onClose={() => {
            setOpen(false);
          }}
          onStarted={(mandate) => {
            setOpen(false);
            setStarted(mandate);
          }}
          zone={zone}
        />
      ) : null}
      {props.isCurrent && props.groups.inForce.length === 0 ? (
        <p className={pageStyles.muted}>
          <span>No mandate is in force.</span> Start one to give nixie temporary permissions.
        </p>
      ) : null}
      {kept.length === 0 ? null : (
        <p role="alert">These rules stayed in force after the mandate ended: {kept.join(', ')}.</p>
      )}
      {props.groups.inForce.length === 0 ? null : (
        <ul aria-label="Mandates in force" className={pageStyles.list}>
          {props.groups.inForce.map((view) => (
            <MandateRow
              onEnded={setKept}
              isCurrent={props.isCurrent}
              key={view.mandate.mandate ?? view.mandate.proposal}
              view={view}
            />
          ))}
        </ul>
      )}
      {started === null || hasEnded ? null : (
        <p role="status">
          The mandate is in force until <ShownTime atMs={started.expiresAtMs} />.
        </p>
      )}
      {others.length === 0 ? null : (
        <Disclosure label={`Other mandates (${String(others.length)})`}>
          <ul aria-label="Other mandates" className={pageStyles.list}>
            {others.map((view, index) => (
              <MandateRow
                key={view.mandate.mandate ?? view.mandate.proposal ?? index}
                view={view}
              />
            ))}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
