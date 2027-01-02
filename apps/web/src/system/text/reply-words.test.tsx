import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { ReplyWords } from './reply-words.tsx';

test('it shows the words of a reply with none of its Markdown', () => {
  const rendered = render(
    <ReplyWords
      text={[
        'Water the **ferns** in [bed 2](https://beds.example) first.',
        '',
        '| Bed | Litres |',
        '| --- | --- |',
        '| North | 4 |',
        '',
        '![The pond](https://beds.example/pond.png)',
      ].join('\n')}
    />,
  );

  expect(rendered.container).toHaveTextContent(
    /^Water the ferns in bed 2 first\. Bed Litres North 4 The pond$/u,
  );

  expect(rendered.container.querySelector('a, img, table, strong')).toBeNull();
});
