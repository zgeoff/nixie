import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps, FormEvent } from 'react';
import { useRef, useState } from 'react';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';
import { Send } from '../send/send.tsx';

// the lip marks where the box stands: the box itself never presses or rises
const formStyles = css({
  '&:has(input:focus), &[data-focus-visible]': {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  _phone: { height: '58', width: '[358px]' },
  backgroundColor: 'lip.plain',
  borderColor: 'border.card',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'press',
  boxShadow: '[0 0 0 0.5px {colors.border.card}]',
  height: '66',
  overflow: 'hidden',
  width: '[664px]',
});

const faceStyles = css({
  _phone: {
    borderRadius: '[26px]',
    gap: '12',
    height: '[48px]',
    paddingLeft: '14',
    paddingRight: '[5px]',
  },
  alignItems: 'center',
  backgroundColor: 'bg.raised',
  borderRadius: '[30px]',
  display: 'flex',
  gap: '14',
  height: '[56px]',
  paddingLeft: '18',
  paddingRight: '7',
  paddingTop: '4',
});

const inputStyles = css({
  _placeholder: { color: 'text.muted' },
  backgroundColor: '[transparent]',
  color: 'text',
  flex: '[1]',
  minWidth: '[0]',
  outline: '[none]',
  textStyle: 'field',
});

export interface MessageBoxProps extends Omit<
  ComponentProps<'form'>,
  'children' | 'className' | 'onSubmit' | 'style'
> {
  readonly onSend: (text: string) => void;
}

export function MessageBox(props: MessageBoxProps) {
  const { onSend, ...formProps } = props;
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const trimmed = text.trim();

    if (trimmed === '') {
      inputRef.current?.focus();

      return;
    }

    onSend(trimmed);
    setText('');
  };

  return (
    <form {...formProps} className={formStyles} onSubmit={handleSubmit}>
      <div className={faceStyles}>
        <BoxButton icon="add" label="Add" />
        <input
          aria-label="Message"
          className={inputStyles}
          onChange={(event) => setText(event.target.value)}
          placeholder="Message nixie"
          ref={inputRef}
          value={text}
        />
        <BoxButton icon="mic" label="Voice typing" />
        <BoxButton icon="call" label="Call" />
        <Send type="submit" />
      </div>
    </form>
  );
}

// each button is 44 by 44 to the touch, and takes the room of its icon alone
const buttonStyles = css({
  '&:is(:focus-visible, [data-focus-visible]) > span': {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
  _focusVisible: { outline: '[none]' },
  alignItems: 'center',
  backgroundColor: '[transparent]',
  color: 'text',
  cursor: 'pointer',
  display: 'inline-flex',
  flexShrink: 0,
  height: '44',
  justifyContent: 'center',
  padding: '0',
  width: '44',
});

const addStyles = css({ marginInline: '[-9px]' });
const smallStyles = css({ marginInline: '[-10px]' });

const holderStyles = css({
  alignItems: 'center',
  borderRadius: 'round',
  display: 'flex',
  height: '32',
  justifyContent: 'center',
  width: '32',
});

interface BoxButtonProps {
  readonly icon: IconName;
  readonly label: string;
}

function BoxButton(props: BoxButtonProps) {
  const isAdd = props.icon === 'add';
  const marginStyles = isAdd ? addStyles : smallStyles;

  return (
    <button aria-label={props.label} className={cx(buttonStyles, marginStyles)} type="button">
      <span className={holderStyles}>
        <Icon name={props.icon} size={isAdd ? '26' : '24'} />
      </span>
    </button>
  );
}
