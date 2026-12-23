import { css } from '@heynixie/styled-system';
import { Ground } from '../ground/ground.tsx';
import { Block } from './block.tsx';

const meta = { title: 'Parts / Block' };

export default meta;

const rowStyles = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '24',
  paddingInline: '8',
});

const narrowStyles = css({ width: '[240px]' });

export function Rest() {
  return (
    <>
      <div className={rowStyles}>
        <Block isOpen={false} label="Window seat, always" onPress={() => {}} owner="user" />
        <Block isOpen={false} label="Swims before work" onPress={() => {}} owner="nixie" />
        <Block isKept isOpen={false} label="No penicillin" onPress={() => {}} owner="user" />
        <Block label="Does not open" owner="nixie" />
      </div>
      <Ground />
    </>
  );
}

export function Open() {
  return (
    <>
      <div className={rowStyles}>
        <Block isOpen label="Window seat, always" onPress={() => {}} owner="user" />
        <Block isOpen label="Swims before work" onPress={() => {}} owner="nixie" />
      </div>
      <Ground />
    </>
  );
}

export function States() {
  return (
    <div className={rowStyles}>
      <Block data-hover isOpen={false} label="Hover" onPress={() => {}} owner="nixie" />
      <Block data-focus-visible isOpen={false} label="Focus" onPress={() => {}} owner="nixie" />
      <Block disabled isOpen={false} label="Disabled" onPress={() => {}} owner="nixie" />
    </div>
  );
}

export function LongWords() {
  return (
    <div className={narrowStyles}>
      <Block
        isOpen={false}
        label="Walks anywhere that takes under half an hour, rain or shine"
        onPress={() => {}}
        owner="nixie"
      />
    </div>
  );
}
