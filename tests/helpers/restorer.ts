import { createBackup, restoreBackup } from '@lib/backup';

const [directory = '', backups = '', ...archives] = process.argv.slice(2);
const everything = {
  world: 'world',
  program: false,
  settings: true,
  playerLists: true,
  mods: false,
};
const subject = {
  id: 'a',
  key: 'key-a',
  name: 'a',
  directory,
  worldName: 'world',
  version: '1.20.1',
  kind: 'vanilla',
  jar: null,
} as const;

for (let round = 0; ; round++) {
  await createBackup(backups, subject, 'before-restore');
  await restoreBackup(archives[round % archives.length] ?? '', directory, 'world', everything);
  process.stdout.write('.');
}
