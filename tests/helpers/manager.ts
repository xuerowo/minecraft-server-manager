import type { ServerProcessOptions } from '@lib/serverProcess';
import { ServerProcess } from '@lib/serverProcess';

const server = new ServerProcess(JSON.parse(process.argv[2] ?? '{}') as ServerProcessOptions);
server.on('line', line => process.stdout.write(`${line}\n`));
