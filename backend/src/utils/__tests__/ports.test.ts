import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    assertHostPortsAbove1024,
    buildAndValidateOpenPortMappings,
    collectHostPortsByProto,
} from '../ports.js';

describe('buildAndValidateOpenPortMappings', () => {
    it('returns empty tcp/udp arrays when payload is null or omitted', () => {
        assert.deepEqual(buildAndValidateOpenPortMappings({}), { ports: { tcp: [], udp: [] } });
        assert.deepEqual(buildAndValidateOpenPortMappings({ portsPayload: null }), { ports: { tcp: [], udp: [] } });
    });

    it('normalizes integer and numeric string ports and preserves labels', () => {
        const result = buildAndValidateOpenPortMappings({
            portsPayload: {
                tcp: [{ host: '25565', container: 25565, label: 'Game' }],
                udp: [{ host: 25566, container: '25566' }],
            },
        });
        assert.deepEqual(result, {
            ports: {
                tcp: [{ host: 25565, container: 25565, label: 'Game' }],
                udp: [{ host: 25566, container: 25566, label: '' }],
            },
        });
    });

    it('rejects non-object, array, primitive, and unknown-key ports payloads (BUG-04)', () => {
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: [{ host: 80, container: 7777 }] as any }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: '8080:80' as any }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: 8080 as any }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: { tcpPorts: [{ host: 8080, container: 80 }] } as any }));
    });

    it('rejects out-of-range ports and non-integer values', () => {
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: { tcp: [{ host: 0, container: 80 }] } }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: { tcp: [{ host: 70000, container: 80 }] } }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: { udp: [{ host: 'abc', container: 80 }] } }));
        assert.throws(() => buildAndValidateOpenPortMappings({ portsPayload: { tcp: [{ host: 8080.5, container: 80 }] } }));
    });

    it('rejects duplicate host ports within the same protocol while allowing same number across TCP/UDP', () => {
        assert.throws(() =>
            buildAndValidateOpenPortMappings({
                portsPayload: {
                    tcp: [
                        { host: 7777, container: 7777 },
                        { host: 7777, container: 7778 },
                    ],
                },
            })
        );

        const crossProto = buildAndValidateOpenPortMappings({
            portsPayload: {
                tcp: [{ host: 7777, container: 7777 }],
                udp: [{ host: 7777, container: 7777 }],
            },
        });
        assert.deepEqual(collectHostPortsByProto(crossProto.ports), { tcp: [7777], udp: [7777] });
    });
});

describe('assertHostPortsAbove1024', () => {
    it('allows ports strictly above 1024', () => {
        assert.doesNotThrow(() => assertHostPortsAbove1024({ tcp: [1025, 25565], udp: [27015] }));
    });

    it('rejects privileged ports <= 1024', () => {
        assert.throws(() => assertHostPortsAbove1024({ tcp: [80, 1024], udp: [] }), /1024/);
        assert.throws(() => assertHostPortsAbove1024({ tcp: [], udp: [53] }), /53/);
    });
});
