import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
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
    <section
      aria-label="Reflections"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '2',
        paddingBlock: '4',
        borderBlockWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <h2 className={pageStyles.subheading}>Reflections</h2>
      {props.reflections.length === 0 ? (
        <p className={pageStyles.muted}>No model has reflected on this moment yet.</p>
      ) : (
        <ul className={pageStyles.list}>
          {props.reflections.map((reflection) => {
            const label = `${reflection.model}, ${formatDay(reflection.atMs)}`;

            return (
              <li
                aria-label={`Reflection by ${label}`}
                className={pageStyles.row}
                key={reflection.reflectionID}
              >
                <div className={pageStyles.rowHeader}>
                  <span className={css({ textStyle: 'noteStrong', color: 'text.muted' })}>
                    {label}
                  </span>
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
                </div>
                <ReplyText text={reflection.text} />
                {asked?.reflectionID === reflection.reflectionID ? (
                  <ConfirmationDialog
                    heading="Remove this reflection?"
                    onDismiss={change.isPending ? null : close}
                  >
                    <p>
                      You’ll remove the reflection by {label}. Your note and the conversation stay.
                    </p>
                    <ConfirmButtons
                      confirmLabel="Remove"
                      cancelLabel="Keep"
                      pending={change.isPending}
                      disabled={change.isOff}
                      onCancel={close}
                      onConfirm={() => {
                        change.send({
                          momentID: moment.momentID,
                          version: asked.version,
                          reflectionID: asked.reflectionID,
                        });
                      }}
                    />
                    {change.failure === null ? null : <p role="alert">{change.failure}</p>}
                    <PressWait press={change.press} />
                  </ConfirmationDialog>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
