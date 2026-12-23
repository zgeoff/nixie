import { buildExampleMemories } from './memory/build-example-memories.ts';
import { MemoryPage } from './memory/memory-page.tsx';

const meta = { title: 'Screens / Memory' };

export default meta;
const months = buildExampleMemories(512);

export function DesktopLight() {
  return <MemoryPage device="desktop" initialMemories={months} theme="light" />;
}

export function DesktopDark() {
  return <MemoryPage device="desktop" initialMemories={months} theme="dark" />;
}

export function PhoneLight() {
  return <MemoryPage device="phone" initialMemories={months} theme="light" />;
}

export function PhoneDark() {
  return <MemoryPage device="phone" initialMemories={months} theme="dark" />;
}

export function DesktopSearching() {
  return (
    <MemoryPage device="desktop" initialMemories={months} initialWords="football" theme="light" />
  );
}

const lisbon = months.filter((memory) => memory.topic === 'Travel/Lisbon');

// everything about a finished trip but one memory, ready to put away
export function DesktopSeveralPicked() {
  return (
    <MemoryPage
      device="desktop"
      initialMemories={months}
      initialPickedIDs={lisbon
        .filter((memory) => !memory.text.startsWith("You'd go back"))
        .map((memory) => memory.id)}
      initialPlace={{ kind: 'topic', topic: 'Travel/Lisbon' }}
      theme="dark"
    />
  );
}

export function PhoneSearching() {
  return (
    <MemoryPage device="phone" initialMemories={months} initialWords="football" theme="dark" />
  );
}

export function FiveMemories() {
  return <MemoryPage device="desktop" initialMemories={buildExampleMemories(5)} theme="light" />;
}

export function TwoThousandMemories() {
  return <MemoryPage device="desktop" initialMemories={buildExampleMemories(2000)} theme="dark" />;
}

export function TwentyThousandMemories() {
  return (
    <MemoryPage device="desktop" initialMemories={buildExampleMemories(20_000)} theme="light" />
  );
}

export function PhoneTwentyThousandMemories() {
  return <MemoryPage device="phone" initialMemories={buildExampleMemories(20_000)} theme="light" />;
}
