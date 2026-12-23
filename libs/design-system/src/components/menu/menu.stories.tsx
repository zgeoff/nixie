import { useState } from 'react';
import type { MenuPlace } from '../types.ts';
import { Menu } from './menu.tsx';

const meta = { title: 'Parts / Menu' };

export default meta;

export function Conversation() {
  return <ChosenMenu start="conversation" />;
}

export function Nested() {
  return <ChosenMenu start="memory" />;
}

interface ChosenMenuProps {
  readonly start: MenuPlace;
}

function ChosenMenu(props: ChosenMenuProps) {
  const [place, setPlace] = useState(props.start);

  return <Menu onSelect={setPlace} selected={place} />;
}
