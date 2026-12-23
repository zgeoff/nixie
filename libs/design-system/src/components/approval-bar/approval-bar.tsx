import { Collapsible } from '@ark-ui/react/collapsible';
import { css } from '@heynixie/styled-system';
import type { ComponentProps, KeyboardEvent } from 'react';
import { useId, useRef, useState } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { TextAction } from '../text-action/text-action.tsx';

const barStyles = css({
  backgroundColor: 'bg.waiting',
  borderColor: 'border.waiting',
  borderStyle: 'solid',
  borderTopRadius: 'bar',
  borderWidth: 'block',
  boxShadow: '[inset 0 0 0 0.25px {colors.border.waiting}]',
  paddingLeft: '18',
  paddingRight: '12',
  width: '[620px]',
});

const openedStyles = css({
  '&[data-state=closed]': { animation: '[collapse {durations.open} {easings.open}]' },
  '&[data-state=open]': { animation: '[expand {durations.open} {easings.open}]' },
  overflow: 'hidden',
});

const openedInsideStyles = css({ paddingBottom: '14', paddingTop: '18' });
const reasonStyles = css({ textStyle: 'reason' });
const answersStyles = css({ alignItems: 'center', display: 'flex', gap: '22', marginTop: '14' });

// the part that shows when closed, 81 high with the borders
const rowStyles = css({
  alignItems: 'center',
  display: 'flex',
  gap: '18',
  height: '[77px]',
  paddingBottom: '10',
});

const wordsStyles = css({
  display: 'flex',
  flex: '[1]',
  flexDirection: 'column',
  gap: '3',
  minWidth: '[0]',
});

const titleStyles = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textStyle: 'waitingTitle',
  whiteSpace: 'nowrap',
});

const jobStyles = css({ textStyle: 'note' });

export interface ApprovalBarProps extends Omit<
  ComponentProps<'section'>,
  'children' | 'className' | 'style' | 'title'
> {
  readonly job: string;
  readonly onAlwaysAllow: () => void;
  readonly onApprove: () => void;
  readonly onDecline: () => void;
  readonly onDefer: () => void;
  readonly onEdit: () => void;
  readonly onOpenChange?: (isOpen: boolean) => void;
  readonly reason: string;
  readonly title: string;
}

// One approval waiting. It grows upward when opened, so its title and Approve stay where they are.
export function ApprovalBar(props: ApprovalBarProps) {
  const {
    job,
    onAlwaysAllow,
    onApprove,
    onDecline,
    onDefer,
    onEdit,
    onKeyDown,
    onOpenChange,
    reason,
    title,
    ...sectionProps
  } = props;

  const [isOpen, setIsOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const titleID = useId();

  const handleOpen = (next: boolean) => {
    setIsOpen(next);
    onOpenChange?.(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape' && isOpen) {
      handleOpen(false);
      moreRef.current?.focus();
    }
  };

  return (
    <section
      aria-labelledby={titleID}
      {...sectionProps}
      className={barStyles}
      onKeyDown={handleKeyDown}
    >
      <Collapsible.Root onOpenChange={(details) => handleOpen(details.open)} open={isOpen}>
        <Collapsible.Content className={openedStyles}>
          <div className={openedInsideStyles}>
            <p className={reasonStyles}>{reason}</p>
            <div className={answersStyles}>
              <Pressable kind="plain" label="Always allow" onClick={onAlwaysAllow} size="small" />
              <TextAction onClick={onEdit} size="quiet">
                Edit
              </TextAction>
              <TextAction onClick={onDefer} size="quiet">
                Defer
              </TextAction>
              <TextAction onClick={onDecline} size="quiet">
                Decline
              </TextAction>
            </div>
          </div>
        </Collapsible.Content>
        <div className={rowStyles}>
          <div className={wordsStyles}>
            <p className={titleStyles} id={titleID}>
              {title}
            </p>
            <p className={jobStyles}>{job}</p>
          </div>
          <Collapsible.Trigger asChild>
            <TextAction ref={moreRef} size="medium">
              {isOpen ? 'Less' : 'More'}
            </TextAction>
          </Collapsible.Trigger>
          <Pressable kind="sky" label="Approve" onClick={onApprove} size="medium" />
        </div>
      </Collapsible.Root>
    </section>
  );
}
