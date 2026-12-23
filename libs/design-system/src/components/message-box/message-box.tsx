import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps, SubmitEvent } from 'react';
import { useRef, useState } from 'react';
import { match } from 'ts-pattern';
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
    borderRadius: '[calc(29px - 1.5 * {borderWidths.press})]',
    gap: '12',
    height: '[calc(52px - 2 * {borderWidths.press})]',
    paddingLeft: '[calc(16px - {borderWidths.press})]',
    paddingRight: '[calc(7px - {borderWidths.press})]',
  },
  alignItems: 'center',
  backgroundColor: 'bg.raised',
  borderRadius: '[calc(33px - 1.5 * {borderWidths.press})]',
  display: 'flex',
  gap: '14',
  height: '[calc(60px - 2 * {borderWidths.press})]',
  paddingLeft: '[calc(20px - {borderWidths.press})]',
  paddingRight: '[calc(9px - {borderWidths.press})]',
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

  const handleSubmit = (event: SubmitEvent) => {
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
          onChange={(event) => {
            setText(event.target.value);
          }}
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
const micStyles = css({ marginInline: '[-10px]' });

// 20 from the icon before it, in place of the row's gap, so both keep the whole of their touch area
const callStyles = css({
  _phone: { marginLeft: '[-2px]' },
  marginLeft: '[-4px]',
  marginRight: '[-10px]',
});

const holderStyles = css({
  alignItems: 'center',
  borderRadius: 'round',
  display: 'flex',
  height: '32',
  justifyContent: 'center',
  width: '32',
});

interface BoxButtonProps {
  readonly icon: Extract<IconName, 'add' | 'call' | 'mic'>;
  readonly label: string;
}

function BoxButton(props: BoxButtonProps) {
  const marginStyles = match(props.icon)
    .with('add', () => addStyles)
    .with('call', () => callStyles)
    .with('mic', () => micStyles)
    .exhaustive();

  return (
    <button aria-label={props.label} className={cx(buttonStyles, marginStyles)} type="button">
      <span className={holderStyles}>
        <Icon name={props.icon} size={props.icon === 'add' ? '26' : '24'} />
      </span>
    </button>
  );
}
