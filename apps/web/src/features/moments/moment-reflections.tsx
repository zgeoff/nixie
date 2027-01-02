import { ActionMenu, ConfirmDialog, Empty, List, Row, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { ChangeStatus } from './change-status.tsx';
import { formatDay } from './format-day.ts';
import type { MomentPartProps, MomentRead } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';

export interface MomentReflectionsProps extends MomentPartProps {
  // the ones on every page read so far
  readonly reflections: MomentRead['reflections'];
}

export function MomentReflections(props: MomentReflectionsProps): ReactNode {
  const moment = props.moment;
  const [asked, setAsked] = useState<{ reflectionID: string; version: number } | null>(null);

  const close = () => {
    setAsked(null);
  };

  const change = useMomentChange('moments.remove-reflection', moment, close);

  return (
    <Section size="group" title="Reflections">
      {props.reflections.length === 0 ? (
        <Empty>No model has reflected on this moment yet.</Empty>
      ) : (
        <List density="compact">
          {props.reflections.map((reflection) => {
            const label = `${reflection.model}, ${formatDay(reflection.atMs)}`;

            return (
              <Row
                aria-label={`Reflection by ${label}`}
                end={
                  <ActionMenu
                    label={`Reflection actions for ${label}`}
                    items={[
                      {
                        label: 'Remove this reflection',
                        disabled: change.isOff,
                        onSelect: () => {
                          setAsked({
                            reflectionID: reflection.reflectionID,
                            version: moment.version,
                          });
                        },
                      },
                    ]}
                  />
                }
                key={reflection.reflectionID}
                title={label}
              >
                <ReplyText text={reflection.text} />
                {asked?.reflectionID === reflection.reflectionID ? (
                  <ConfirmDialog
                    cancelLabel="Keep"
                    confirmLabel="Remove"
                    heading="Remove this reflection?"
                    isDisabled={change.isOff}
                    isPending={change.isBusy}
                    onCancel={close}
                    onConfirm={() => {
                      change.send({
                        momentID: moment.momentID,
                        version: asked.version,
                        reflectionID: asked.reflectionID,
                      });
                    }}
                    status={<ChangeStatus change={change} />}
                  >
                    You’ll remove the reflection by {label}. Your note and the conversation stay.
                  </ConfirmDialog>
                ) : null}
              </Row>
            );
          })}
        </List>
      )}
    </Section>
  );
}
