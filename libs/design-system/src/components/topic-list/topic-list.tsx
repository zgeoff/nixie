import { css, cva, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { Icon } from '../icon/icon.tsx';
import { SlippedName } from '../slipped-name/slipped-name.tsx';

// the margin is the room the selected topic's outline needs beside the names
const listStyles = css({ marginLeft: '[-14px]' });

const topicStyles = cva({
  base: {
    _phone: { height: '44' },
    alignItems: 'center',
    backgroundColor: '[transparent]',
    borderRadius: 'block',
    color: 'text',
    cursor: 'pointer',
    display: 'flex',
    gap: '9',
    height: '40',
    paddingBlock: '0',
    textAlign: 'left',
    textStyle: 'menuItem',
    whiteSpace: 'nowrap',
  },
  variants: {
    isSelected: { false: { paddingInline: '14' }, true: { paddingInline: '0' } },
  },
});

const insideStyles = css({ marginLeft: '16' });

const nameStyles = css({
  'button:is(:hover, [data-hover]) > &': {
    _hoverable: {
      textDecorationLine: 'underline',
      textDecorationThickness: '[1.5px]',
      textUnderlineOffset: '[4px]',
    },
  },
});

const countStyles = css({ color: 'text.muted', textStyle: 'listDetail' });

export interface Topic {
  readonly count: number;
  readonly id: string;

  // one level in, under the topic before it
  readonly isInside?: boolean;
  readonly name: string;
}

export interface TopicListProps extends Omit<
  ComponentProps<'nav'>,
  'children' | 'className' | 'onSelect' | 'style'
> {
  readonly onBack?: () => void;
  readonly onSelect: (id: string) => void;
  readonly selectedID: string;
  readonly topics: readonly Topic[];
}

// The topics that narrow a list. The way back to all of them shows when the caller handles it.
export function TopicList(props: TopicListProps) {
  const { onBack, onSelect, selectedID, topics, ...navProps } = props;

  return (
    <nav aria-label="Topics" {...navProps} className={listStyles}>
      {onBack !== undefined && (
        <button
          className={cx(topicStyles({ isSelected: false }), focusRingStyles)}
          onClick={onBack}
          type="button"
        >
          <Icon name="back" size="20" />
          <span className={nameStyles}>All topics</span>
        </button>
      )}
      <ul>
        {topics.map((topic) => {
          const isSelected = topic.id === selectedID;

          return (
            <li className={cx(topic.isInside === true && insideStyles)} key={topic.id}>
              <button
                aria-current={isSelected ? 'true' : undefined}
                className={cx(topicStyles({ isSelected }), focusRingStyles)}
                onClick={() => {
                  onSelect(topic.id);
                }}
                type="button"
              >
                {isSelected ? (
                  <SlippedName>
                    {topic.name}
                    <span className={countStyles}>{topic.count}</span>
                  </SlippedName>
                ) : (
                  <>
                    <span className={nameStyles}>{topic.name}</span>
                    <span className={countStyles}>{topic.count}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
