'use strict';

const net = require('net');
const SOCKET = '/run/raslin777-mgu-uplink/scan.sock';

// The companion accepts no commands or arguments. Connecting asks it to
// request one scan if the radio is available. Status reads stay independent.
class HotspotScans {
    constructor() {
        this.timer = null;
        this.client = null;
        this.state = '';
    }

    setActive(active) {
        if (!active) {
            if (this.timer !== null) clearInterval(this.timer);
            this.timer = null;
            if (this.client) this.client.destroy();
            this.client = null;
            this.state = '';
        } else if (this.timer === null) {
            this.timer = setInterval(() => this.tick(), 5000);
            this.tick();
        }
    }

    tick() {
        if (this.timer === null || this.client) return;
        const client = this.client = net.createConnection(SOCKET);
        let line = '';
        const finish = state => {
            if (this.client !== client) return;
            this.client = null;
            this.state = state;
            client.destroy();
        };
        client.setTimeout(3500, () => finish('unavailable'));
        client.on('data', data => {
            line += data.toString('ascii');
            if (line.length > 32) return finish('unavailable');
            if (line.indexOf('\n') < 0) return;
            const reply = line.trim();
            finish(['requested','idle','waiting','denied'].indexOf(reply) >= 0 ? reply : 'unavailable');
        });
        client.on('error', err => finish(err.code === 'ENOENT' ? 'missing' : 'unavailable'));
        client.on('close', () => finish('unavailable'));
    }
}

module.exports = { HotspotScans };
