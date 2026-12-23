import { Trace } from './trace.tsx';

const meta = { title: 'Parts / Trace' };

export default meta;

export function OneThing() {
  return <Trace items={['action']} words="Added 1 event" />;
}

export function TwoThings() {
  return <Trace items={['memory', 'file']} words="1 memory, 1 file, 6 seconds" />;
}

export function ThreeThings() {
  return <Trace items={['memory', 'memory', 'action']} words="2 memories, 1 search, 9 seconds" />;
}
