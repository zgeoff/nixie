import { startWeb } from '@heynixie/web';
import { webModules } from './web-modules.ts';

// The warning before a resume stands above the tasks that the restore cut.
startWeb({ modules: webModules, notices: ['backups', 'tasks'] });
