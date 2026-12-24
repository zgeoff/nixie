import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import type { RuleGroups } from './collect-mandate-views.ts';
import { MandateForm } from './mandate-form.tsx';
import { MandateRow } from './mandate-row.tsx';

export interface MandatesSectionProps {
  readonly groups: RuleGroups;
}

// The mandates in force, a form that starts one, and the others folded away.
export function MandatesSection(props: MandatesSectionProps): ReactNode {
  const zone = useNixieZone();
  const [isOpen, setOpen] = useState(false);
  const [startedUntilMs, setStartedUntilMs] = useState<number | null>(null);
  const others = props.groups.others;

  return (
    <section aria-label="Mandates" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Mandates</h2>
      {props.groups.inForce.length === 0 ? (
        <p className={pageStyles.muted}>No mandate is in force.</p>
      ) : (
        <ul aria-label="Mandates in force" className={pageStyles.list}>
          {props.groups.inForce.map((view) => (
            <MandateRow key={view.mandate.mandate ?? view.mandate.proposal} view={view} />
          ))}
        </ul>
      )}
      {startedUntilMs === null ? null : (
        <p role="status">
          The mandate is in force until <ShownTime atMs={startedUntilMs} />.
        </p>
      )}
      <button
        aria-expanded={isOpen}
        className={pageStyles.button}
        onClick={() => {
          setOpen(!isOpen);
          setStartedUntilMs(null);
        }}
        type="button"
      >
        {isOpen ? 'Close the form' : 'Start a mandate'}
      </button>
      {isOpen && zone !== null ? (
        <MandateForm
          onStarted={(expiresAtMs) => {
            setOpen(false);
            setStartedUntilMs(expiresAtMs);
          }}
          zone={zone}
        />
      ) : null}
      {others.length === 0 ? null : (
        <details>
          <summary className={css({ cursor: 'pointer', fontSize: 'sm' })}>
            Other mandates ({others.length})
          </summary>
          <ul aria-label="Other mandates" className={pageStyles.list}>
            {others.map((view, index) => (
              <MandateRow
                key={view.mandate.mandate ?? view.mandate.proposal ?? index}
                view={view}
              />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
