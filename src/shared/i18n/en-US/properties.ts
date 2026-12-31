import type { Messages } from '../index';

export const properties: Messages['properties'] = {
  groups: {
    gameplay: 'Gameplay',
    world: 'World',
    players: 'Players & permissions',
    network: 'Connection',
    performance: 'Performance',
    resources: 'Resource pack',
    advanced: 'Advanced',
  },
  options: {
    peaceful: 'Peaceful',
    easy: 'Easy',
    normal: 'Normal',
    hard: 'Hard',
    survival: 'Survival',
    creative: 'Creative',
    adventure: 'Adventure',
    spectator: 'Spectator',
    'world-normal': 'Normal',
    'world-flat': 'Superflat',
    'world-large-biomes': 'Large biomes',
    'world-amplified': 'Amplified',
    'compression-deflate': 'Standard (Deflate)',
    'compression-lz4': 'Fast (LZ4)',
    'compression-none': 'None',
  },
  items: {
    gamemode: {
      label: 'Default game mode',
      help: 'The mode new players start in. Players who have joined before keep their own mode.',
    },
    difficulty: {
      label: 'Difficulty',
      help: 'Affects how strong monsters are and how hunger works. On Peaceful there are no monsters and hunger does not drop.',
    },
    pvp: {
      label: 'Players can hurt each other',
      help: 'When off, players cannot directly damage one another.',
    },
    'allow-flight': {
      label: 'Allow flight',
      help: 'When off, survival players who float too long are kicked. Turn it on for flight mods, or if lag gets people kicked by mistake.',
    },
    'force-gamemode': {
      label: 'Reset game mode on join',
      help: 'When on, players go back to the default game mode every time they join.',
    },
    'enable-command-block': {
      label: 'Command blocks',
      help: 'Command blocks only work when this is on. Adventure and minigame maps usually need it.',
    },
    'allow-nether': {
      label: 'The Nether',
      help: 'When off, portals no longer take players to the Nether.',
    },
    'spawn-monsters': {
      label: 'Spawn monsters',
      help: 'When off, zombies, skeletons and other monsters do not appear naturally.',
    },
    'spawn-animals': {
      label: 'Spawn animals',
      help: 'When off, cows, sheep and other animals do not appear naturally.',
    },
    'spawn-npcs': {
      label: 'Spawn villagers',
      help: 'When off, villagers do not appear naturally.',
    },
    'announce-player-achievements': {
      label: 'Announce achievements',
      help: 'Tells everyone in chat when a player earns an achievement.',
    },
    'level-seed': {
      label: 'World seed',
      help: 'Decides what the terrain looks like. The same seed in the same version gives the same terrain. Leave empty for a random one.',
    },
    'level-type': {
      label: 'World type',
      help: 'The terrain style of a new world, such as normal or superflat.',
    },
    hardcore: {
      label: 'Hardcore',
      help: 'Players cannot respawn after dying and can only spectate. Difficulty is locked to Hard.',
    },
    'spawn-protection': {
      label: 'Spawn protection radius',
      help: 'Only operators can build or break this many blocks around the world spawn. 0 turns it off. It has no effect while there are no operators.',
    },
    'level-name': {
      label: 'World folder name',
      help: 'Which world folder the server opens. A name that does not exist creates a new world, and the old one is kept.',
    },
    'generate-structures': {
      label: 'Generate structures',
      help: 'When off, new worlds have no villages, temples or other structures.',
    },
    'generator-settings': {
      label: 'World generator settings',
      help: 'Fine details for superflat and similar worlds, written as JSON. A mistake stops the server from starting, so keep the default if unsure.',
    },
    'max-world-size': {
      label: 'World border limit',
      help: 'How many blocks from the center the world border can reach. Rarely needs changing.',
    },
    'max-build-height': {
      label: 'Build height limit',
      help: 'The highest block players can build at.',
    },
    'initial-enabled-packs': {
      label: 'Data packs enabled at creation',
      help: 'Data packs to enable when the world is created, separated by commas.',
    },
    'initial-disabled-packs': {
      label: 'Data packs disabled at creation',
      help: 'Data packs not to enable automatically when the world is created, separated by commas.',
    },
    'max-players': {
      label: 'Player limit',
      help: 'How many players can be online at once. More players need more memory and upload bandwidth.',
    },
    'white-list': {
      label: 'Whitelist',
      help: 'When on, only players on the list can join. Recommended when playing with friends.',
    },
    'online-mode': {
      label: 'Verify Minecraft accounts',
      help: "When on, only players with a real account can join. When off, anyone can use another name, even an operator's. After switching, players may appear as new characters and seem to lose their items.",
    },
    'enforce-whitelist': {
      label: 'Kick players not on the whitelist',
      help: 'When the whitelist changes, kicks online players who are not on it.',
    },
    'player-idle-timeout': {
      label: 'Idle kick time (minutes)',
      help: 'Kicks players who do nothing for this long. 0 means never.',
    },
    'op-permission-level': {
      label: 'Operator level',
      help: 'The level given to new operators. 1 ignores spawn protection, 2 allows most cheat commands, 3 can kick and ban, 4 can stop the server.',
    },
    'function-permission-level': {
      label: 'Function permission level',
      help: 'Which level of commands data pack functions can use. Normally keep 2.',
    },
    'enforce-secure-profile': {
      label: 'Require signed chat',
      help: 'When on, players without a signing key from Mojang cannot join. This blocks people on some unofficial launchers.',
    },
    'previews-chat': {
      label: 'Chat preview',
      help: 'Shows players how the server will display a message before they send it.',
    },
    'hide-online-players': {
      label: 'Hide the player list',
      help: 'Does not show who is online in the multiplayer server list.',
    },
    'prevent-proxy-connections': {
      label: 'Block proxy connections',
      help: 'Refuses players whose network differs from the one they signed in to Mojang with. This can also block people who use a VPN normally.',
    },
    'chat-spam-threshold-seconds': {
      label: 'Chat spam limit (seconds)',
      help: 'Players who send too many messages in a short time are kicked. Higher is more relaxed. 0 means never.',
    },
    'command-spam-threshold-seconds': {
      label: 'Command spam limit (seconds)',
      help: 'Players who run too many commands in a short time are kicked. Higher is more relaxed. 0 means never.',
    },
    'broadcast-console-to-ops': {
      label: 'Show console results to operators',
      help: 'When a command is run in the console, online operators see the result too.',
    },
    'broadcast-rcon-to-ops': {
      label: 'Show RCON results to operators',
      help: 'When a command is run through RCON, online operators see the result too.',
    },
    'enable-code-of-conduct': {
      label: 'Show a code of conduct',
      help: 'Shows your rules before players join. Put one text file per language in the codeofconduct folder of the server.',
    },
    motd: {
      label: 'Server description',
      help: 'The text under the server name in the multiplayer list.',
    },
    'server-port': {
      label: 'Port',
      help: 'The number players connect to. Every server on this PC needs its own. If you change it, also update your router forwarding and the address you gave to friends.',
    },
    'server-ip': {
      label: 'Bind to IP address',
      help: 'Only accepts connections on one network address of this PC. Normally leave it empty. A wrong value stops the server from starting.',
    },
    'enable-status': {
      label: 'Show as online in the list',
      help: 'When off, the server looks offline in the multiplayer list, but people who know the address can still join.',
    },
    'enable-legacy-status': {
      label: 'Answer old versions',
      help: 'Lets games older than 1.7 see the server as online in their list.',
    },
    'accepts-transfers': {
      label: 'Accept transferred players',
      help: 'Lets other servers send players here with the transfer command.',
    },
    'allowed-connection-ids': {
      label: 'Allowed connection IDs',
      help: 'Only accepts connections whose address has one of these IDs before the @, separated by commas. Leave empty for no limit.',
    },
    'log-ips': {
      label: 'Record player IPs',
      help: 'When off, player IP addresses are not written to the server log.',
    },
    'rate-limit': {
      label: 'Packet limit per second',
      help: 'Kicks players who send more packets than this each second. 0 means no limit.',
    },
    'network-compression-threshold': {
      label: 'Compression threshold (bytes)',
      help: 'Only data larger than this is compressed. Lower saves bandwidth but uses more CPU. -1 turns compression off.',
    },
    'key-rotation-period-seconds': {
      label: 'Key rotation interval (seconds)',
      help: 'How often the server replaces its connection key. 0 uses a new key for every connection.',
    },
    'view-distance': {
      label: 'View distance (chunks)',
      help: 'How far players can see. Higher shows more but uses a lot of memory and network. Lower this first if the game lags.',
    },
    'simulation-distance': {
      label: 'Simulation distance (chunks)',
      help: 'How far from players mobs, crops and machines keep working. Lowering it clearly reduces CPU load.',
    },
    'pause-when-empty-seconds': {
      label: 'Pause when empty (seconds)',
      help: 'How long after everyone leaves the world pauses to save resources. Crops do not grow while paused. -1 never pauses.',
    },
    'entity-broadcast-range-percentage': {
      label: 'Mob display distance (%)',
      help: 'How far away players can see mobs and other players. Lower uses less network.',
    },
    'max-tick-time': {
      label: 'Stop when stuck for (milliseconds)',
      help: 'Shuts the server down if a single step takes longer than this, so it does not hang forever. -1 turns the check off.',
    },
    'sync-chunk-writes': {
      label: 'Write worlds synchronously',
      help: 'Saving is slower, but the world is less likely to be damaged by a power cut. Best left on.',
    },
    'region-file-compression': {
      label: 'World file compression',
      help: 'Only affects data written from now on. LZ4 is faster but makes larger files. No compression uses the most space.',
    },
    'max-chained-neighbor-updates': {
      label: 'Chained update limit',
      help: 'How many updates one block change can set off, to prevent crash machines. A negative number means no limit.',
    },
    'use-native-transport': {
      label: 'Linux network boost',
      help: 'Only matters on Linux. It makes no difference on Windows.',
    },
    'resource-pack': {
      label: 'Resource pack URL',
      help: 'A resource pack players are offered when they join. It must be a link that downloads a ZIP file directly.',
    },
    'require-resource-pack': {
      label: 'Require the resource pack',
      help: 'When on, players who decline the resource pack cannot join.',
    },
    'resource-pack-prompt': {
      label: 'Resource pack message',
      help: 'The text shown when players are asked to download it, written as a JSON text component.',
    },
    'resource-pack-sha1': {
      label: 'Resource pack checksum (SHA-1)',
      help: 'Confirms the download is correct. Update it whenever the pack changes, or players may keep using the old one.',
    },
    'resource-pack-hash': {
      label: 'Resource pack checksum',
      help: 'Confirms the download is correct. Update it whenever the pack changes.',
    },
    'resource-pack-id': {
      label: 'Resource pack ID (UUID)',
      help: 'Tells resource packs apart. Leave empty to create one automatically.',
    },
    'enable-rcon': {
      label: 'Remote console (RCON)',
      help: 'Lets other tools run server commands over the network. It is not encrypted, so use a strong password and do not expose it to the internet.',
    },
    'rcon-port': {
      label: 'RCON port',
      help: 'The port used by the remote console. It cannot be shared with another server.',
    },
    'rcon-password': {
      label: 'RCON password',
      help: 'The password for the remote console. RCON does not start if this is empty.',
    },
    'enable-query': {
      label: 'Status query (Query)',
      help: 'Lets monitoring sites and tools read the player count and list. Normally not needed.',
    },
    'query-port': {
      label: 'Query port',
      help: 'The UDP port used by the status query.',
    },
    'management-server-enabled': {
      label: 'Management interface',
      help: 'Turns on the official interface that lets outside tools control the server. Leave it off if you do not use such tools.',
    },
    'management-server-host': {
      label: 'Management address',
      help: 'The address the management interface listens on. localhost means only this PC can connect.',
    },
    'management-server-port': {
      label: 'Management port',
      help: '0 picks a port automatically at each start.',
    },
    'management-server-secret': {
      label: 'Management key',
      help: 'The key outside tools use to connect, made of 40 letters or digits. Leave empty to create one automatically.',
    },
    'management-server-allowed-origins': {
      label: 'Web origins allowed to manage',
      help: 'Which web pages can connect to the management interface, separated by commas.',
    },
    'management-server-tls-enabled': {
      label: 'Encrypt management',
      help: 'Uses TLS for the management interface. A certificate file is required when this is on.',
    },
    'management-server-tls-keystore': {
      label: 'Management certificate file',
      help: 'The path of the TLS certificate file (PKCS12 format).',
    },
    'management-server-tls-keystore-password': {
      label: 'Management certificate password',
      help: 'The password that opens the certificate file.',
    },
    'status-heartbeat-interval': {
      label: 'Management status interval (seconds)',
      help: 'How often status is sent to outside tools. 0 turns it off.',
    },
    'status-contact-details': {
      label: 'Owner contact details',
      help: 'Contact information attached to the server status. Anyone who queries the status may be able to read it. The game does not show it.',
    },
    'bug-report-link': {
      label: 'Bug report URL',
      help: 'The report link players see on the disconnect screen and in the pause menu. Leave empty to hide it.',
    },
    'enable-jmx-monitoring': {
      label: 'JMX monitoring',
      help: 'Lets Java monitoring tools read how long each server step takes.',
    },
    'text-filtering-config': {
      label: 'Chat filter settings',
      help: 'Used internally by the official Realms service. Normally leave it empty.',
    },
    'text-filtering-version': {
      label: 'Chat filter version',
      help: 'The format version of the chat filter settings. Normally keep 0.',
    },
    'snooper-enabled': {
      label: 'Send usage statistics',
      help: 'Regularly sends anonymous usage data to Mojang.',
    },
  },
};
