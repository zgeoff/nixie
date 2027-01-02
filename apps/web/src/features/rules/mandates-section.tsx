import {
  Disclosure,
  Empty,
  List,
  Loading,
  Notice,
  Pressable,
  Section,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieZone } from '../../system/utils/use-nixie-zone.ts';
import type { RuleGroups } from './collect-mandate-views.ts';
import { MandateForm } from './mandate-form.tsx';
import { MandateRow } from './mandate-row.tsx';
import type { StartedMandate } from './types.ts';

export interface MandatesSectionProps {
  readonly groups: RuleGroups;

  // the name of each rule, by its short ID
  readonly names: ReadonlyMap<string, string>;

  // false once a later read failed, so the mandates may be old
  readonly isCurrent: boolean;
}

// The mandates in force, a form that starts one, and the others folded away.
export function MandatesSection(props: MandatesSectionProps): ReactNode {
  const zone = useNixieZone();
  const [isOpen, setOpen] = useState(false);
  const [started, setStarted] = useState<StartedMandate | null>(null);
  const [kept, setKept] = useState<readonly string[]>([]);
  const inForce = props.groups.inForce;
  const others = props.groups.others;
  const hasEnded = others.some((view) => view.mandate.mandate === started?.mandate);

  return (
    <Section
      actions={
        <Pressable
          aria-haspopup="dialog"
          kind="plain"
          label="Start a mandate"
          onClick={() => {
            setOpen(true);
            setStarted(null);
          }}
          size="small"
        />
      }
      detail="Permissions that end by themselves."
      title="Mandates"
    >
      {isOpen && zone === null ? <Loading>Waiting for the time zone…</Loading> : null}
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
      {kept.length === 0 ? null : (
        <div role="alert">
          <Notice tone="yellow">
            These rules stayed in force after the mandate ended:{' '}
            {kept.map((rule) => props.names.get(rule) ?? rule).join(', ')}.
          </Notice>
        </div>
      )}
      {props.isCurrent && inForce.length === 0 ? <Empty>No mandate is in force.</Empty> : null}
      {inForce.length === 0 ? null : (
        <List aria-label="Mandates in force">
          {inForce.map((view) => (
            <MandateRow
              isCurrent={props.isCurrent}
              key={view.mandate.mandate ?? view.mandate.proposal}
              onEnded={setKept}
              view={view}
            />
          ))}
        </List>
      )}
      {started === null || hasEnded ? null : (
        <p role="status">
          The mandate is in force until <ShownTime atMs={started.expiresAtMs} />.
        </p>
      )}
      {others.length === 0 ? null : (
        <Disclosure label={`Other mandates (${String(others.length)})`}>
          <List aria-label="Other mandates">
            {others.map((view, index) => (
              <MandateRow
                key={view.mandate.mandate ?? view.mandate.proposal ?? index}
                view={view}
              />
            ))}
          </List>
        </Disclosure>
      )}
    </Section>
  );
}
