import { TextLink } from '../../src/index.ts';

export default function TextLinkSection() {
  return (
    <p>
      The beans follow the <TextLink href="#calendar">planting calendar</TextLink>, and you can{' '}
      <TextLink href="#change">change their week</TextLink> until you sow them.
    </p>
  );
}
