import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { readDone } from '../../system/act/read-done.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';

const codeStyle = css({
  fontFamily: 'mono',
  fontSize: '2xl',
  fontWeight: 'bold',
  letterSpacing: '0.12em',
  display: 'inline-block',
  backgroundColor: 'bright.yellow',
  color: 'text.onBright',
  overflowWrap: 'anywhere',
  borderRadius: 'block',
  paddingInline: '3',
  paddingBlock: '1',
});

// Gives the code that signs a wall screen in. Such a screen reaches nothing but its own page.
export function AddScreen(): ReactNode {
  const press = usePress('devices.issue-code', null, 'none');

  const issue = useMutation({
    mutationFn: async () => {
      const ended = await press.run({
        clientActionID: crypto.randomUUID(),
        sessionKind: 'screen',
      });

      return readDone(press.name, ended);
    },
    gcTime: 0,
  });

  const issued = issue.data?.kind === 'issued' ? issue.data : null;

  return (
    <section
      aria-label="Add a screen"
      className={css({
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '3',
        backgroundColor: 'bg.waiting',
        borderRadius: 'panel',
        padding: '4',
      })}
    >
      <div className={css({ flex: '1 1 19rem', minWidth: '0', display: 'grid', gap: '1' })}>
        <h2 className={pageStyles.subheading}>Add a screen</h2>
        <p>
          Open nixie on the wall display and enter the code there. You can only view what nixie
          shows, tap it and control that screen.
        </p>
      </div>
      <Pressable
        icon="add"
        kind="sky"
        size="medium"
        label="Get a code"
        disabled={issue.isPending}
        onClick={() => {
          issue.mutate();
        }}
      />
      {issued === null ? null : (
        <p
          role="status"
          className={css({
            width: 'full',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '3',
            alignItems: 'center',
          })}
        >
          <span aria-label="Code" className={codeStyle}>
            {issued.code}
          </span>{' '}
          <span className={pageStyles.muted}>
            It works once, until <ShownTime atMs={issued.expiresAtMs} />.
          </span>
        </p>
      )}
      {issue.data?.kind === 'reused' ? <p role="alert">The code did not come. Ask again.</p> : null}
      {issue.isError ? (
        <p role="alert">{describePressError('The code did not come.', issue.error)}</p>
      ) : null}
    </section>
  );
}
