import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import type { ForgetPlan } from './types.ts';

export interface ForgetLinesProps {
  // undefined until every module answered or ran out of time
  readonly plan: ForgetPlan | undefined;

  // the module whose program made what you forget, if any
  readonly ranBy?: string | null;

  // whether a module that can't answer keeps the forget off
  readonly needsEveryAnswer?: boolean;
}

const block = css({ flexBasis: 'full' });
const items = css({ listStyleType: 'disc', paddingInlineStart: '5' });

// What else a forget takes and what it leaves, in each module's words, and which module could not say.
export function ForgetLines(props: ForgetLinesProps): ReactNode {
  if (props.plan === undefined) {
    return (
      <p className={block} role="status">
        Checking what else this touches…
      </p>
    );
  }

  const unchecked = props.plan.unchecked.filter((name) => name !== props.ranBy);
  const isRunUnchecked = unchecked.length < props.plan.unchecked.length;

  return (
    <>
      {props.plan.lines.map((line) => (
        <div className={block} key={line.sentence}>
          <p>{line.sentence}</p>
          {line.items.length === 0 ? null : (
            <ul className={items}>
              {line.items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {isRunUnchecked ? (
        <p className={block} role="status">
          nixie couldn't check what this run wrote, so its files may stay. You can forget them on
          the Files page.
        </p>
      ) : null}
      {unchecked.length > 0 && props.needsEveryAnswer === true ? (
        <p className={block} role="alert">
          The forget could not read what it removes. Reload the page to try again.
        </p>
      ) : null}
      {unchecked.length > 0 && props.needsEveryAnswer !== true ? (
        <p className={block} role="status">
          nixie couldn't check {unchecked.join(' or ')} for what else this touches. You can still
          forget it.
        </p>
      ) : null}
    </>
  );
}
