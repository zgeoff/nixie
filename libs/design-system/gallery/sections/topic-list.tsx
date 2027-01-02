import type { ReactNode } from 'react';
import { TopicList } from '../../src/index.ts';

export default function TopicListSection(): ReactNode {
  return (
    <TopicList
      topics={[
        { id: 'herbs', link: <a href="#topic-list">Herbs</a>, count: 12 },
        { id: 'roots', link: <a href="#topic-list">Roots</a>, count: 4 },
      ]}
    />
  );
}
