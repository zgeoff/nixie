import { css } from '@heynixie/styled-system';
import type { ComponentProps, ReactNode } from 'react';

const replyStyles = css({
  _phone: { textStyle: 'replyPhone', width: '[342px]' },
  display: 'flex',
  flexDirection: 'column',
  gap: '12',
  maxWidth: 'full',
  textStyle: 'reply',
  width: '[600px]',
});

export interface ReplyProps extends Omit<ComponentProps<'div'>, 'className' | 'style'> {
  readonly summary?: ReactNode;
}

// nixie's words, with no box around them
export function Reply(props: ReplyProps) {
  const { children, summary, ...divProps } = props;

  return (
    <div {...divProps} className={replyStyles}>
      {children}
      {summary}
    </div>
  );
}
