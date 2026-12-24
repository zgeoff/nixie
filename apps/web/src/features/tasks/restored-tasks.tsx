import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectRestoredTasks } from './collect-restored-tasks.ts';

const box = css({ marginInline: 'auto', maxWidth: '3xl', padding: '4', width: 'full' });

// After a restore, the tasks that were in the middle of something in the copy, until you resume nixie.
export function RestoredTasks(): ReactNode {
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const isRestored = status.data?.holds.some((hold) => hold.reason === 'kernel.restored') ?? false;

  const restored = useQuery({
    ...buildOperationQuery(nixie, 'threads.read-restored', {}),
    enabled: isRestored,
  });

  const listed = useQuery({
    ...buildOperationQuery(nixie, 'tasks.list', { include: 'all' }),
    enabled: isRestored,
  });

  if (!isRestored || restored.data === undefined || restored.data === null) {
    return null;
  }

  const cut = collectRestoredTasks(restored.data.threads, listed.data?.tasks ?? []);

  if (cut.length === 0) {
    return null;
  }

  return (
    <section aria-label="What the restore cut" className={box}>
      <p>
        This copy is from <ShownTime atMs={restored.data.copiedAtMs} />. These tasks were in the
        middle of something then:
      </p>
      <ul className={pageStyles.list}>
        {cut.map((task) => (
          <li className={pageStyles.muted} key={task.taskID}>
            <Link className={pageStyles.link} params={{ taskID: task.taskID }} to="/tasks/$taskID">
              {task.name}
            </Link>
            {task.hasOpenStep ? ' · a step was open' : null}
            {task.openActions === 0
              ? null
              : ` · ${task.openActions} ${task.openActions === 1 ? 'action waits' : 'actions wait'} for an outcome`}
          </li>
        ))}
      </ul>
    </section>
  );
}
