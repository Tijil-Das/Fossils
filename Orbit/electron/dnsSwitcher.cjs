const { exec } = require('child_process');
const sudo = require('sudo-prompt');
const util = require('util');

const execAsync = util.promisify(exec);

const SUDO_OPTIONS = {
  name: 'Orbit Focus Mode',
};

// Check for Admin Rights (Windows)
const isAdmin = async () => {
  try {
    await execAsync('fltmc');
    return true;
  } catch {
    return false;
  }
};

class DnsSwitcher {
  /**
   * Parse `netsh interface ip show config` to find active adapters.
   * Returns generic info, we might need a more robust parser or specific command per adapter.
   */
  async getActiveAdapters() {
    try {
      // We need both IPv4 and IPv6 config
      const [v4Result, v6Result] = await Promise.all([
        execAsync('netsh interface ip show config').catch(e => ({ stdout: '' })),
        execAsync('netsh interface ipv6 show config').catch(e => ({ stdout: '' }))
      ]);

      const adapters = new Map();

      // Helper to parse config output
      const parseConfig = (output, type) => {
        const sections = output.split(/^Configuration for interface/m);
        for (const section of sections) {
          const nameMatch = section.match(/"([^"]+)"/);
          if (!nameMatch) continue;
          const name = nameMatch[1];

          if (!adapters.has(name)) {
            adapters.set(name, { name, ipv4Dns: [], ipv6Dns: [] });
          }
          const adapter = adapters.get(name);

          // Check active state strictly? 
          // For now, capture DNS logic.

          const dnsMatches = section.matchAll(/(?:DNS servers configured through DHCP|Statically Configured DNS Servers):\s+([0-9a-fA-F:.]+)/g);
          const dnsList = [];

          // Iterate lines to handle multiple DNS servers listed on new lines
          const lines = section.split('\n');
          let capturing = false;
          for (const line of lines) {
            if (line.includes('DNS servers configured through DHCP:') || line.includes('Statically Configured DNS Servers:')) {
              capturing = true;
              const parts = line.split(':');
              // The IP is the part after the LAST colon (for IPv4) or complex for IPv6?
              // Actually netsh output format: "   Statically Configured DNS Servers:    8.8.8.8"
              // IPv6: "   Statically... :    2001:4860:..."
              // We need to be careful with splitting by ':' for IPv6.

              const labelEnd = line.indexOf(': ');
              if (labelEnd !== -1) {
                const val = line.substring(labelEnd + 2).trim();
                if (val && val !== 'None') dnsList.push(val);
              }
            } else if (capturing) {
              const trimmed = line.trim();
              if (!trimmed) {
                // Empty line ends section?
              } else if (trimmed.includes(':')) {
                // Could be next field "Register with..."
                if (trimmed.startsWith('Register with')) capturing = false;
                else if (type === 'ipv6') {
                  // IPv6 address might look like "2001:..."
                  dnsList.push(trimmed);
                }
              } else if (type === 'ipv4' && /^[0-9.]+$/.test(trimmed)) {
                dnsList.push(trimmed);
              }
            }
          }

          if (type === 'ipv4') adapter.ipv4Dns = dnsList;
          else adapter.ipv6Dns = dnsList;
        }
      };

      parseConfig(v4Result.stdout, 'ipv4');
      parseConfig(v6Result.stdout, 'ipv6');

      // Filter for connected adapters?
      // Usually adapters with an IP address are connected.
      // We can rely on `Connected` status if we used `netsh interface show interface`.

      return Array.from(adapters.values()).filter(a => a.ipv4Dns.length > 0 || a.ipv6Dns.length > 0);
    } catch (e) {
      console.error('Failed to get adapters:', e);
      return [];
    }
  }

  /**
   * Sets DNS to localhost (127.0.0.1 / ::1) for specific adapters.
   * Uses sudo-prompt.
   */
  async setDnsToLocalhost(adapterNames) {
    if (!adapterNames || adapterNames.length === 0) return;

    // Build massive batch command
    const commands = [];

    for (const name of adapterNames) {
      // Set IPv4 to 127.0.0.1
      commands.push(`netsh interface ip set dns name="${name}" source=static addr=127.0.0.1`);
      // Set IPv6 to ::1
      commands.push(`netsh interface ipv6 set dns name="${name}" source=static addr=::1`);
    }

    const fullCommand = commands.join(' & ');

    // Optimization: If already Admin, use direct exec (Instant)
    if (await isAdmin()) {
      console.log('[DnsSwitcher] Already Admin, executing directly...');
      return execAsync(fullCommand);
    }

    return new Promise((resolve, reject) => {
      sudo.exec(fullCommand, SUDO_OPTIONS, (err, stdout) => {
        if (err) reject(err);
        else resolve(stdout);
      });
    });
  }

  /**
   * Restores DNS settings from backup.
   * @param {Array<{name: string, ipv4Dns: string[], ipv6Dns: string[]}>} backups 
   */
  async restoreDns(backups) {
    if (!backups || backups.length === 0) return;

    const commands = [];

    for (const backup of backups) {
      const { name, ipv4Dns, ipv6Dns } = backup;

      // Restore IPv4
      if (!ipv4Dns || ipv4Dns.length === 0) {
        commands.push(`netsh interface ip set dns name="${name}" source=dhcp`);
      } else {
        // First one is 'set', subsequent are 'add'
        // Wait, netsh ip set dns ... addr=primary
        // netsh ip add dns ... addr=secondary index=2
        commands.push(`netsh interface ip set dns name="${name}" source=static addr=${ipv4Dns[0]}`);
        for (let i = 1; i < ipv4Dns.length; i++) {
          commands.push(`netsh interface ip add dns name="${name}" addr=${ipv4Dns[i]} index=${i + 1}`);
        }
      }

      // Restore IPv6
      if (!ipv6Dns || ipv6Dns.length === 0) {
        commands.push(`netsh interface ipv6 set dns name="${name}" source=dhcp`);
      } else {
        commands.push(`netsh interface ipv6 set dns name="${name}" source=static addr=${ipv6Dns[0]}`);
        for (let i = 1; i < ipv6Dns.length; i++) {
          commands.push(`netsh interface ipv6 add dns name="${name}" addr=${ipv6Dns[i]} index=${i + 1}`);
        }
      }
    }

    const fullCommand = commands.join(' & ');

    // Optimization: If already Admin, use direct exec (Instant)
    if (await isAdmin()) {
      console.log('[DnsSwitcher] Already Admin, executing directly...');
      return execAsync(fullCommand);
    }

    return new Promise((resolve, reject) => {
      sudo.exec(fullCommand, SUDO_OPTIONS, (err, stdout) => {
        if (err) reject(err);
        else resolve(stdout);
      });
    });
  }
}

module.exports = new DnsSwitcher();
