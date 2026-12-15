import type { ComputerTools } from '@heynixie/connectors/computer';
import { createService } from '../feature/create-service';

export const desktop = createService<ComputerTools>('desktop');
