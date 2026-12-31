import type { Messages } from '../index';

export const mods: Messages['mods'] = {
  problem: {
    'wrong-version': "Doesn't support this server's Minecraft version",
    'missing-dependency': 'Needs: {missing}',
    unreadable: 'Damaged, or not made for this type of server',
  },
  blocker: {
    'no-version': 'No version works with this server',
    'no-version-dependency': '{with} needs this, but no version works with this server',
    'client-only': "Only works on a player's computer",
    incompatible: "Can't be used with {with}",
  },
  errors: {
    'mod-not-found':
      'Couldn\'t find "{name}". It may have been removed or renamed. Refresh the list and try again.',
    'mod-plan-blocked': "These can't be installed: {names}. Deselect them to install the rest.",
    'mod-unreadable':
      '"{name}" isn\'t made for this type of server. Your existing files weren\'t changed. Try a different one.',
    'mod-wrong-version':
      '"{name}" doesn\'t support Minecraft {version}. Your existing files weren\'t changed. Try another version or a different one.',
    'mod-dependency-missing':
      '"{name}" also needs {missing}. Your existing files weren\'t changed. Install or update what it needs first.',
    'mod-incompatible':
      '"{name}" and "{other}" can\'t be used together. Your existing files weren\'t changed. Disable or update one of them first.',
    'mod-duplicate':
      'You already have a copy of "{name}": {file}. Remove the old copy, then try again.',
    'mod-needed-by':
      '{dependents} needs "{name}". The server may not start without it, so handle those too.',
    'mod-restore-pending':
      "The file change was interrupted and the old files aren't back yet. Stop the server, then refresh the list to restore them automatically.",
    'mod-client-none':
      "Your friends don't need to install anything. They can join with the regular game.",
    'mod-client-unresolved':
      "Couldn't tell whether your friends need these: {names}. Check their download pages.",
  },
};
