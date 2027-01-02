import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
  const change = useMomentChange('moments.remove-reflection', moment);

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
                <span className={css({ textStyle: 'noteStrong', color: 'text.muted' })}>
                  {label}
                </span>
                <ReplyText text={reflection.text} />
                <div className={pageStyles.actions}>
                  <Pressable
                    label="Remove this reflection"
                    kind="plain"
                    size="small"
                    disabled={change.isOff}
                    onClick={() => {
                      change.send({
                        momentID: moment.momentID,
                        version: moment.version,
                        reflectionID: reflection.reflectionID,
                      });
                    }}
                    type="button"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
    </section>
  );
}
