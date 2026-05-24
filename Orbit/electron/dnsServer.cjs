const dns2 = require('dns2');
const dgram = require('dgram');
const {
    DNS_UPSTREAM_TIMEOUT_MS,
    DNS_PORT_MIN,
    DNS_PORT_MAX,
    DNS_STANDARD_PORT
} = require('./values.cjs');

const INTERNAL_SAFELIST = [
    'connectivity.check.ipv6.microsoft.com',
    'connectivity.check.ipv4.microsoft.com',
    'www.msftconnecttest.com',
    'ipv6.msftconnecttest.com',
    'time.windows.com',
    'googleapis.com', // Often needed for critical background services/updates
    'gstatic.com',
    'accounts.google.com'
];

class FocusDnsServer {
    constructor(userBlocklist = [], upstreamDnsList = []) {
        this.blocklist = new Set(userBlocklist);
        // Deep copy/ensure upstreamDnsList has valid entries.
        // Default fallback if empty
        this.upstreams = upstreamDnsList.length > 0 ? upstreamDnsList : ['8.8.8.8', '1.1.1.1'];

        // Fallback port range
        this.portMin = DNS_PORT_MIN;
        this.portMax = DNS_PORT_MAX;

        this.server = null;
        this.activePort = null;
    }

    /**
     * Updates the user blocklist dynamically
     * @param {string[]} newBlocklist 
     */
    updateBlocklist(newBlocklist) {
        this.blocklist = new Set(newBlocklist);
    }

    /**
     * Check if domain (or subdomain) is in blocklist
     * @param {string} domain 
     * @returns {boolean}
     */
    isBlocked(domain) {
        if (!domain) return false;
        const normalized = domain.toLowerCase().replace(/\.$/, ''); // Remove trailing dot

        // 1. Check Internal Safelist First
        for (const safe of INTERNAL_SAFELIST) {
            if (normalized === safe || normalized.endsWith('.' + safe)) {
                return false;
            }
        }

        // 2. Check User Blocklist
        // Check exact match or subdomain match
        for (const blocked of this.blocklist) {
            const blockedNorm = blocked.toLowerCase();
            if (normalized === blockedNorm || normalized.endsWith('.' + blockedNorm)) {
                return true;
            }
        }

        return false;
    }

    async resolveUpstream(name, type, upstreamIp) {
        // Simple upstream resolver using dns2 packet format
        // In a real implementation we might want proper caching or retry logic
        const { Packet } = dns2;
        // We can use dns2.UDPClient or just dgram. 
        // dns2 provides a nice Promise wrapper:
        try {
            const result = await dns2.resolve(name, type, upstreamIp);
            return result;
        } catch (e) {
            // null or undefined to signal failure so we can try next upstream
            return null;
        }
    }

    setBlocklist(newList) {
        this.blocklist = newList;
    }

    async handleRequest(request, send, client) {
        const { Packet } = dns2;
        const response = Packet.createResponseFromRequest(request);
        const [question] = request.questions;

        if (!question) {
            return send(response);
        }

        const { name, type } = question; // type is number (1=A, 28=AAAA)

        // --- 1. BLOCKING LOGIC ---
        if (this.isBlocked(name)) {
            // Send NXDOMAIN
            response.header.rcode = 3; // NXDOMAIN
            // console.log(`[DNS] Blocked: ${name}`);
            return send(response);
        }

        // --- 2. UPSTREAM FORWARDING ---
        // Try primary then fallbacks
        let retrievedAnswers = null;

        // Map query type number to dns2 type string if needed, 
        // but dns2.resolve accepts 'A', 'AAAA' etc. or raw type? 
        // dns2.resolve(name, type, ns) -> type can be string.
        // We need to convert numeric type to string string for dns2.resolve helper usually?
        // checking dns2 docs: `dns2.resolve` signature: (name, type = 'A', ns = '8.8.8.8', port = 53)

        let typeStr = 'A';
        if (type === 28) typeStr = 'AAAA';
        if (type === 1) typeStr = 'A';
        // For other types, we might just forward A? Or try to map?
        // For now support A and AAAA explicitly as requested.

        // If it's not A or AAAA, we might typically just forward it or ignore.
        // Let's forward everything to be safe for connectivity not just browsing.
        // Assuming dns2 doesn't have a direct helper for strictly numeric types easily without lookup,
        // we might need to handle this carefully.
        // Actually, we can check node-dns2 implementation or just write a raw forwarder.
        // For simplicity with `dns2` package, let's try the high level first.

        for (const upstream of this.upstreams) {
            try {
                // UDPClient returns a resolve function: (name, type, class) => Promise<Packet>
                const resolve = dns2.UDPClient({ dns: upstream, timeout: DNS_UPSTREAM_TIMEOUT_MS });
                const result = await resolve(name, typeStr);
                if (result && result.answers && result.answers.length > 0) {
                    retrievedAnswers = result.answers;
                    break;
                }
            } catch (err) {
                // console.warn(`[DNS] Upstream ${upstream} failed for ${name}: ${err.message}`);
                continue;
            }
        }

        if (retrievedAnswers) {
            response.answers = retrievedAnswers;
            // Copy authority/additional if needed or keep simple
            return send(response);
        } else {
            // If all upstreams fail, create SERVFAIL or just nothing
            response.header.rcode = 2; // SERVFAIL
            return send(response);
        }
    }

    /**
     * Attempts to bind to a port in range [min, max]
     */
    async bindServer() {
        // Priority: Port 53 (Standard DNS). Required for Windows system-wide DNS.
        // Then 5353-5356 (User requested high port fallback, but this won't work for system DNS without proxy).
        // We will try 53 first.
        const ports = [DNS_STANDARD_PORT];
        for (let p = this.portMin; p <= this.portMax; p++) {
            ports.push(p);
        }

        for (const p of ports) {
            try {
                await new Promise((resolve, reject) => {
                    const s = dns2.createServer({
                        udp: true,
                        handle: this.handleRequest.bind(this)
                    });

                    s.on('listening', () => {
                        this.server = s;
                        this.activePort = p;
                        resolve();
                    });

                    s.on('error', (err) => {
                        s.close();
                        reject(err);
                    });

                    // Try binding. If 53 fails (EACCES), it means we need Admin or it's taken.
                    s.listen({ udp: { port: p, address: '127.0.0.1', type: 'udp4' } });
                });

                console.log(`[DNS] Server bound to 127.0.0.1:${p}`);
                return p;
            } catch (err) {
                // Continue to next port
            }
        }
        throw new Error(`Could not bind DNS server to any port (Tried ${DNS_STANDARD_PORT}, ${this.portMin}-${this.portMax})`);
    }

    async start() {
        this.activePort = await this.bindServer();
        return this.activePort;
    }

    close() {
        if (this.server) {
            this.server.close();
            this.server = null;
            this.activePort = null;
        }
    }
}

module.exports = FocusDnsServer;
