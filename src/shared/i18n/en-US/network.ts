import type { Messages } from '../index';

export const network: Messages['network'] = {
  address: {
    failed: 'The last test could not reach this address. Do not send it to friends yet.',
    lan: 'For people on the same Wi-Fi or router as you.',
    vpn: 'For friends in the same {name} network as you.',
    public: 'For friends anywhere else.',
  },
  verdict: {
    reachable: {
      title: 'Friends can join',
      what: 'We just reached your server from the internet.',
      next: 'Send your public address to friends. They can add it under Multiplayer in Minecraft.',
    },
    'not-running': {
      title: 'The server is not ready yet',
      what: 'Nothing is accepting players on port {port} yet.',
      next: 'Start the server, wait until it shows as running, then check again.',
    },
    'port-closed': {
      title: 'Blocked at your router',
      what: 'Connections from outside stop at your router and never reach port {port} on this computer.',
      next: 'Turn on automatic port opening first. If that fails, forward TCP {port} to this computer in your router settings, or use playit.gg.',
    },
    cgnat: {
      title: 'Blocked at your internet provider',
      what: 'Your provider shares one public address between several homes, so outside connections cannot reach yours. Changing your router will not help.',
      next: 'Ask your provider for your own public IP address, or use playit.gg, which needs no network changes.',
    },
    'double-nat': {
      title: 'Blocked at a second router',
      what: 'There is another router or modem in front of your router, and it stops the connection.',
      next: 'Switch the one in front to bridge mode, or forward TCP {port} on it to your router. If it is not yours to change, use playit.gg.',
    },
    firewall: {
      title: 'Blocked by the firewall on this computer',
      what: 'Windows Firewall does not let Java accept connections from outside.',
      next: 'Open Windows Security, go to Firewall & network protection, choose Allow an app through firewall, tick both Private and Public for Java, then check again.',
    },
    'check-unavailable': {
      title: 'Cannot test from outside right now',
      what: 'You may be offline, the test service may not be responding, a VPN may be on, or this server may have status replies turned off (enable-status).',
      next: 'Check your connection, turn off any VPN and try again in a few minutes. You can also just ask a friend to join.',
    },
    unknown: {
      title: 'Still not reachable from outside',
      what: 'Your router and Windows Firewall look fine, but the outside test still fails.',
      next: 'Check whether your antivirus has its own firewall and allow Java there. If that does not help, your provider may be blocking it, and playit.gg is the quickest way around.',
    },
  },
  mapping: {
    off: {
      title: 'Not open',
      what: 'Your router is not sending port {port} to this computer.',
      next: 'Turn this on if friends elsewhere want to join. You can leave it off if everyone is on your network.',
    },
    opening: {
      title: 'Opening',
      what: 'Asking your router to open port {port}.',
      next: 'This usually takes a few seconds.',
    },
    open: {
      title: 'Open',
      what: 'Your router sends connections on port {port} to this computer.',
      next: 'Check whether friends can join. Ports opened by this app close when the server stops.',
    },
    'no-router': {
      title: 'No answer from your router',
      what: 'No router here supports opening ports automatically. Usually its UPnP option is turned off.',
      next: 'Turn on UPnP in your router settings and try again. If you cannot find it, forward TCP {port} to this computer yourself, or use playit.gg.',
    },
    refused: {
      title: 'Your router said no',
      what: 'Your router answered but would not open port {port}.',
      next: 'Check whether your router stops UPnP from changing settings, or forward TCP {port} to this computer yourself.',
    },
    conflict: {
      title: 'Port already taken',
      what: 'Another device or program already uses port {port} on your router. This app will leave it alone.',
      next: 'Give this server a different port, such as 25566, and try again.',
    },
  },
  consent: {
    check: {
      title: 'Test from outside',
      body: 'Your public IP address and port are sent to mcstatus.io, and to mcsrvstat.us if needed, so they can try to reach your server. Your public IP is looked up through icanhazip.com, ipify.org or Amazon. No world or player data is sent.',
      accept: 'Agree and test',
    },
    openPort: {
      title: 'Open a port on your router',
      body: 'Anyone on the internet will be able to try to connect to this server. The port closes when the server stops.',
      accept: 'Agree and open',
    },
  },
  blocked: {
    title: 'Windows is blocking your friends',
    body: 'If Windows is asking whether to let Java use the network, choose Allow. If not, open the firewall settings, click Change settings, and tick both Private and Public for Java.',
    action: 'Open firewall settings',
  },
  reminder: {
    whitelist:
      'The whitelist is off, so anyone who knows the address can join. Add your friends and turn it on first.',
    offlineMode:
      "This server does not verify Minecraft accounts, so anyone can use any name, including an operator's. Turn on account verification before opening it to others.",
  },
  tunnel: {
    title: 'Let friends join with playit.gg',
    what: 'playit.gg is a free third-party service. It gives you an address that leads to your computer. You do not need to set up your router, and friends do not see your home IP.',
    status: {
      missing: 'playit is not installed on this computer.',
      stopped: 'playit is installed but not running. Open it from the Start menu.',
      running: 'playit is running.',
    },
    steps: {
      install: {
        title: 'Download and install',
        body: 'Get the Windows version from the official playit.gg site and install it.',
        action: 'Open download page',
      },
      login: {
        title: 'Sign in and link this computer',
        body: 'Open playit and follow its link to sign in or register in your browser, then add this computer to your account.',
      },
      create: {
        title: 'Create a tunnel',
        body: 'On the Tunnels page, choose this computer, pick Minecraft Java, set the port to {port} and select Create tunnel.',
        action: 'Open Tunnels page',
      },
      paste: {
        title: 'Paste the address here',
        body: 'Select Copy address and paste it below. This app connects once to make sure friends can reach it.',
        placeholder: 'For example example.joinmc.link',
      },
    },
    works: 'This address works. You can send it to friends.',
    fails:
      'This address does not respond yet. Make sure the server and playit are both running, and that the tunnel uses port {port}.',
    keepRunning: 'Keep playit and the server running while friends play.',
  },
  errors: {
    'port-not-closed':
      'Could not confirm that your router closed port {port}. Make sure the router is on and try again, or delete the rule named Worldstead in your router settings.',
    'join-address-invalid':
      '"{address}" does not look like a server address. Paste the address from playit as is, for example example.joinmc.link.',
  },
};
