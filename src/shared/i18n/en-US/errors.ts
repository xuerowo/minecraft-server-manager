import type { Messages } from '../index';

export const errors: Messages['errors'] = {
  unexpected:
    'Something unexpected went wrong. Try again. Details are in the log files, under app settings: {detail}',
  cancelled: 'Cancelled.',
  offline: "Can't reach {host}. Check your connection and try again.",
  'http-status': "{host} can't respond right now ({status}). Try again in a while.",
  'download-corrupt': 'The download was incomplete and has been discarded. Try again.',
  'disk-full':
    'Not enough disk space. Free some up and try again. Your existing files were not touched.',
  'file-locked': '"{file}" is in use by another program. Close it and try again.',
  'permission-denied': "Windows won't allow writing here. {file}",
  'server-not-found': "Can't find this server. Its folder may have been moved.",
  'server-running': 'The server is still running. Stop it first.',
  'server-not-running': "The server isn't running.",
  'server-busy': 'This server is busy with another task. Wait for it to finish.',
  'servers-active': 'Some servers are still running. Stop them all before changing folders.',
  'name-invalid':
    '"{name}" can\'t be used as a name. Avoid \\ / : * ? " < > | and don\'t end with a period.',
  'name-taken': '"{name}" already exists. Pick another name.',
  'eula-required': 'You need to accept the Minecraft EULA before starting.',
  'port-in-use':
    'Port {port} is in use by another program. Close it, or change the port in Settings.',
  'port-shared': '"{owner}" is using port {port}. Stop it, or change the port in Settings.',
  'jar-missing': 'No server jar was found in the folder.',
  'version-unavailable': "This version can't be downloaded right now ({version}).",
  'java-unavailable':
    'No suitable Java for this server, and it can\'t be downloaded automatically. Choose a java.exe under "Launch and Java" in Settings.',
  'java-download-failed': 'Downloading Java {major} failed. Check your connection and try again.',
  'start-timeout':
    'The server took too long to get ready. Open the console to see where it stopped.',
  'launch-script-invalid':
    "Can't read this part of {file}: {detail}. Go to settings and choose “Rebuild launch settings”.",
  'memory-invalid':
    "The memory setting is invalid. The minimum can't exceed the maximum, or what this PC has.",
  'world-not-found': 'Can\'t find the world "{name}".',
  'world-newer-than-server':
    'This world was saved by a newer version ({world}). Opening it with {server} would damage it, so the server was not started. Switch the server to the same version or newer to play.',
  'downgrade-refused': "Can't go from {from} back to {to}. Older versions damage the world.",
  'kind-change-refused': "Can't switch directly from {from} to {to}.",
  'trash-failed': "Couldn't move it to the Recycle Bin. It may be in use. Nothing was deleted.",
  'trial-run-failed':
    'The new version failed its test run, so the previous one is back and your world is unchanged. Cause: {cause}',
  'mods-unsupported': "This kind of server can't use mods or plugins.",
  'world-in-use': '"{name}" is the active world and can\'t be deleted.',
  'archive-unsafe':
    "This archive has a file name that is unsafe or that Windows can't use ({file}), so it was not extracted.",
  'archive-too-large':
    'There are too many files in here, or they are too large to handle, so it was not used.',
  'archive-no-world':
    "There's no Minecraft Java Edition world in here. A world folder contains level.dat.",
  'archive-corrupt': 'The archive is damaged. Download it again and retry.',
  'backup-incomplete':
    "Some files couldn't be backed up, so this backup was discarded. Your world is unchanged.",
  'backup-not-found': "Can't find this backup. It may have been moved.",
  'backup-corrupt': "This backup is damaged and can't be restored. Try another one.",
  'restore-rolled-back': "The restore didn't finish. Everything is back to how it was.",
  'restore-would-overwrite':
    'Restoring would overwrite another world, "{name}", so nothing was changed. Move that world folder elsewhere, then restore.',
  'restore-unprotected':
    'The current "{file}" couldn\'t be backed up first, so nothing was restored. Your files are unchanged.',
  'save-timeout': "The server didn't confirm saving in time, so this backup was cancelled.",
  'property-invalid': '"{value}" isn\'t valid for {key}.',
  'player-not-found': 'No Minecraft account is named "{name}". Check the spelling.',
  'player-lookup-failed': 'Can\'t reach Mojang to look up "{name}". Try again in a while.',
  'player-not-joined':
    '"{name}" has not joined recently, and this server does not verify Minecraft accounts, so the change would go to the wrong account. Wait until they join, or stop the server first.',
  'player-change-unconfirmed':
    'The server did not apply the change for "{name}". Check its reply in the console and try again, or stop the server first.',
  'whitelist-incomplete':
    'Could not whitelist: {names}. The whitelist is still off so they are not locked out. Other players added: {count}. Try again, or turn on "Whitelisted players only" yourself.',
  'whitelist-not-switched':
    'The server did not switch the whitelist. Check its reply in the console and try again, or stop the server first.',
  'ip-invalid': '"{ip}" is not a valid IP address. Enter four numbers like 203.0.113.7.',
  'list-corrupt':
    '{file} is damaged. It was left alone so no entries are lost. Restore the player lists from a backup, or fix the file by hand.',
  'directory-unavailable': "Can't open this folder: {path}",
  'world-name-unsafe':
    'The world folder name "{name}" cannot be used. Set level-name in Settings to a plain folder name without slashes, and avoid existing folders such as mods or plugins.',
  'running-elsewhere':
    'This server is already running outside Worldstead, for example from start.bat. Type stop in that window, wait for it to close, then try again.',
  'swap-incomplete':
    "Replacing files was interrupted. The originals are safe in {folder}. Close any program using this server's files and press Start again to put them back automatically.",
  'swap-record-damaged':
    'The record of the last file replacement is damaged, so nothing was touched. The original files may be in a folder starting with old- inside {folder}.',
  'backup-interrupted':
    'The server stopped during the backup, so the incomplete backup was discarded. Back up again now that it has stopped.',
  'backups-inside-servers':
    'Backups cannot be kept inside the servers folder, or they would disappear along with a deleted server. Choose another folder.',
  'inside-program':
    'This is where Worldstead itself is installed, and updating or uninstalling changes it. Choose another folder.',
};
