import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

const listStyles = css({ listStyleType: 'none', minWidth: '0' });

const topicStyles = css({
  _phone: { minHeight: '44px' },
  alignItems: 'center',
  borderRadius: 'block',
  color: 'text',
  display: 'flex',
  gap: '9px',
  minHeight: '40px',
  paddingInline: '14px',
  textStyle: 'menuItem',
  position: 'relative',
  justifyContent: 'space-between',
  '& a::after': { content: "''", inset: '0', position: 'absolute' },
  _hover: { backgroundColor: 'bg.slip' },
});

const countStyles = css({
  color: 'text.muted',
  textStyle: 'listDetail',
  flexShrink: 0,
  maxWidth: '50%',
});

interface TopicListProps {
  readonly topics: readonly {
    readonly id: string;
    readonly link: ReactNode;
    readonly count: ReactNode;
  }[];
}

export function TopicList(props: TopicListProps) {
  return (
    <ul className={listStyles}>
      {props.topics.map((topic) => (
        <li key={topic.id} className={topicStyles}>
          {topic.link} <span className={countStyles}>{topic.count}</span>
        </li>
      ))}
    </ul>
  );
}
