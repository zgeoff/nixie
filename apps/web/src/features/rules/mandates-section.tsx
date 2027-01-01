import type { ReactNode } from 'react';
import { useState } from 'react';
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
  const others = props.groups.others;
  const hasEnded = others.some((view) => view.mandate.mandate === started?.mandate);

  return (
    <section aria-label="Mandates" className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Mandates</h2>{' '}
        <Pressable
          aria-expanded={isOpen}
          kind="plain"
          size="medium"
          label={isOpen ? 'Close the form' : 'Start a mandate'}
          onClick={() => {
            setOpen(!isOpen);
            setStarted(null);
          }}
          type="button"
        />
      </div>
      <p className={pageStyles.muted}>
        A mandate lets nixie act under a set of temporary permissions. You can end it early.
      </p>
      {isOpen && zone !== null ? (
        <MandateForm
          onStarted={(mandate) => {
            setOpen(false);
            setStarted(mandate);
          }}
          zone={zone}
        />
      ) : null}
      {props.isCurrent && props.groups.inForce.length === 0 ? (
        <p className={pageStyles.muted}>No mandate is in force.</p>
      ) : null}
      {props.groups.inForce.length === 0 ? null : (
        <ul aria-label="Mandates in force" className={pageStyles.list}>
          {props.groups.inForce.map((view) => (
            <MandateRow key={view.mandate.mandate ?? view.mandate.proposal} view={view} />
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
