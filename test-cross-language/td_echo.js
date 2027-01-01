// Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
/**
 * Decode and encode again each document read from stdin.
 *
 * One JSON object per line: {"transport": "json"|"xml"|"msgpack", "wire": text}.
 * A MessagePack wire is hexadecimal. The output has the same form.
 * td_echo.py and genro-tytx-rs examples/td_echo.rs are the same program.
 */

import { createInterface } from 'node:readline';
import { fromTytx, toTytx } from '../js/src/index.js';

function echo({ transport, wire }) {
    let result;
    if (transport === 'msgpack') {
        const bytes = Uint8Array.from(Buffer.from(wire, 'hex'));
        result = Buffer.from(toTytx(fromTytx(bytes, transport), transport)).toString('hex');
    } else {
        result = toTytx(fromTytx(wire, transport), transport);
    }
    return { transport, wire: result };
}

for await (const line of createInterface({ input: process.stdin })) {
    console.log(JSON.stringify(echo(JSON.parse(line))));
}
