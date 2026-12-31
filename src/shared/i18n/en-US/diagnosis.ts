import type { Messages } from '../index';

export const diagnosis: Messages['diagnosis'] = {
  'out-of-memory': {
    title: 'Ran out of memory',
    what: 'The server used up all {memory} it was given and stopped.',
    next: 'In Settings, raise the memory limit by 1 to 2 GB and start again. If it is already high, lower the view distance or remove some mods.',
  },
  'not-enough-system-memory': {
    title: 'This PC cannot spare enough memory',
    what: 'This PC does not have {memory} free for the server right now, so it could not start.',
    next: 'Close other programs that use a lot of memory and try again, or lower the memory in Settings.',
  },
  'port-in-use': {
    title: 'Port {port} is already in use',
    what: 'Another program is using port {port}. Usually another server is still running.',
    next: 'Stop the other server, or choose a different port in Settings and start again.',
  },
  'java-too-old': {
    title: 'Java is too old',
    what: 'This server needs Java {required} or newer.',
    next: 'In Settings, switch Java to automatic. The right version is downloaded without touching the Java already on this PC.',
  },
  'java-too-new': {
    title: 'Java is too new',
    what: 'This server does not support the current Java. It needs Java {required}.',
    next: 'In Settings, switch Java to automatic. The right version is downloaded without touching the Java already on this PC.',
  },
  'java-args-invalid': {
    title: 'A Java argument is wrong',
    what: 'Java does not accept "{argument}", or it conflicts with another setting.',
    next: 'Remove or correct it under Java arguments in Settings. If you are not sure, clear the field to go back to the defaults.',
  },
  'java-missing': {
    title: 'No usable Java found',
    what: 'The chosen Java no longer exists or cannot run.',
    next: 'In Settings, switch Java to automatic and the right version is downloaded.',
  },
  'world-newer': {
    title: 'The world is newer than the server',
    what: 'This world was opened in a newer Minecraft, and an older server cannot read it. Forcing it can damage the world, so do not keep retrying.',
    next: 'Upgrade the server to the version of the world, or restore a backup from the older version in Worlds & backups.',
  },
  'world-locked': {
    title: 'The world is in use by another program',
    what: 'Another server or program already has this world open. The server did not start, to keep the save safe.',
    next: 'Close whatever is using the world and try again. If everything is closed, restarting the PC clears it.',
  },
  'world-corrupt': {
    title: 'The world save is damaged',
    what: 'The server cannot read the main data of this world. The file may have been damaged by a crash or power loss.',
    next: 'Restore the latest good backup in Worlds & backups. The current files are kept before restoring.',
  },
  'mod-dependency-missing': {
    title: '"{mod}" is missing something it needs',
    what: '"{mod}" needs "{dependency}", which is not installed.',
    next: 'Install "{dependency}" in Mods, or disable "{mod}" and start again.',
  },
  'mod-incompatible': {
    title: '"{mod}" does not work with "{dependency}"',
    what: '"{mod}" does not support the current version of "{dependency}", or the two cannot be used together.',
    next: 'Update "{mod}" to a supported version in Mods. If there is none, disable it for now.',
  },
  'mod-duplicate': {
    title: '"{mod}" is installed more than once',
    what: 'There are two or more copies of "{mod}" in the mods folder, and the server cannot tell which one to use.',
    next: 'In Mods, keep the newest copy and remove the others.',
  },
  'mod-crash': {
    title: '"{mod}" caused an error',
    what: '"{mod}" ran into an error and took the server down with it.',
    next: 'Update "{mod}" in Mods. If it still happens, disable it and start again.',
  },
  'plugin-failed': {
    title: 'The plugin "{plugin}" failed',
    what: 'The plugin "{plugin}" could not load or run, which is the likely reason the server stopped.',
    next: 'Update "{plugin}" in Mods, or disable it and start again.',
  },
  'config-invalid': {
    title: 'A settings file has an error',
    what: 'The server cannot understand "{where}", so it could not start.',
    next: 'For server.properties, set that item back to its default in Settings. For other files or data packs, fix the content or move it away and start again.',
  },
  'jar-corrupt': {
    title: 'A program file is damaged or missing',
    what: '"{file}" cannot be read. The download may be incomplete, or the file was deleted or is the wrong one.',
    next: 'For the server program, download the same version again. For a mod or plugin, remove it in Mods and install it again.',
  },
  'eula-not-accepted': {
    title: 'The terms have not been accepted',
    what: 'Mojang requires you to accept the Minecraft End User License Agreement before a server can start.',
    next: 'Read and accept the terms, then start again.',
  },
  'disk-full': {
    title: 'The disk is full',
    what: 'The disk that holds this server is full, so the world could not be saved.',
    next: 'Free up a few GB, for example by deleting old backups, and start again. If part of the world is missing, restore it in Worlds & backups.',
  },
  watchdog: {
    title: 'The server was stuck for too long',
    what: 'The server stopped responding for a while, so a safety check shut it down. Common causes are huge numbers of mobs, redstone machines, or a faulty mod.',
    next: 'Try starting it again. If it keeps happening, lower the view and simulation distance in Settings and check recently added mods.',
  },
  unknown: {
    title: 'The server stopped unexpectedly',
    what: 'The log does not show a clear reason.',
    next: 'Try starting it again. If it stops again, open the console to see the last messages, or restore the latest backup.',
  },
};
