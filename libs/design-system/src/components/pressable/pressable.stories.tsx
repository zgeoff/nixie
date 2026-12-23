import { css } from '@heynixie/styled-system';
import { Pressable } from './pressable.tsx';

const meta = { title: 'Parts / Pressable' };

export default meta;
const rowStyles = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '24' });

export function Rest() {
  return (
    <div className={rowStyles}>
      <Pressable kind="plain" label="Put away" size="small" />
      <Pressable icon="call" kind="plain" label="Call" size="medium" />
      <Pressable kind="sky" label="Approve" size="medium" />
      <Pressable kind="pink" label="Approve" size="large" />
      <Pressable aria-label="Menu" icon="menu" kind="plain" shape="round" size="menu" />
    </div>
  );
}

export function Hover() {
  return (
    <div className={rowStyles}>
      <Pressable data-hover kind="plain" label="Call" size="medium" />
      <Pressable data-hover kind="pink" label="Approve" size="large" />
    </div>
  );
}

export function Press() {
  return (
    <div className={rowStyles}>
      <Pressable data-active kind="plain" label="Call" size="medium" />
      <Pressable data-active kind="pink" label="Approve" size="large" />
    </div>
  );
}

export function Focus() {
  return (
    <div className={rowStyles}>
      <Pressable data-focus-visible kind="plain" label="Call" size="medium" />
      <Pressable
        aria-label="Menu"
        data-focus-visible
        icon="menu"
        kind="plain"
        shape="round"
        size="menu"
      />
    </div>
  );
}

export function Disabled() {
  return (
    <div className={rowStyles}>
      <Pressable disabled kind="plain" label="Call" size="medium" />
      <Pressable disabled kind="sky" label="Approve" size="medium" />
    </div>
  );
}
