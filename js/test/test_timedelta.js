// Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
/**
 * Tests for TimeDelta, the value of the TD suffix.
 *
 * test-cross-language/td_fixtures.json holds the cases. tests/test_timedelta.py
 * and genro-tytx-rs tests/test_timedelta.rs read the same file.
 */

import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    TimeDelta, toTytx, fromTytx, toTytxIter, fromTytxIter, registerType, registerClass,
    getRegisteredType,
} from '../src/index.js';
import { SUFFIX_TO_TYPE, _resetCustomTypes } from '../src/registry.js';

const FIXTURES = JSON.parse(readFileSync(
    new URL('../../test-cross-language/td_fixtures.json', import.meta.url), 'utf8'));
const xmlRoot = text => `<?xml version="1.0" ?><tytx_root>${text}</tytx_root>`;
const bytes = hex => Uint8Array.from(Buffer.from(hex, 'hex'));

// A value from the expected.json convention: {"_type": name, "value": text}.
function build(spec) {
    if (Array.isArray(spec)) return spec.map(build);
    if (spec !== null && typeof spec === 'object') {
        if (spec._type === 'timedelta') return new TimeDelta(...spec.value.split(',').map(BigInt));
        return Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, build(v)]));
    }
    return spec;
}

describe('TD wire', () => {
    for (const c of FIXTURES.valid) {
        test(`scalar ${c.name}`, () => {
            const value = new TimeDelta(BigInt(c.months), BigInt(c.days), BigInt(c.microseconds));
            const suffixed = `${c.payload}::TD`;
            for (const [transport, wire] of [
                [null, suffixed],
                ['json', `"${suffixed}"`],
                ['xml', xmlRoot(suffixed)],
                ['msgpack', bytes(c.msgpack)],
            ]) {
                assert.deepEqual(toTytx(value, transport), wire);
                const decoded = fromTytx(wire, transport);
                assert.ok(decoded instanceof TimeDelta);
                assert.deepEqual(
                    [decoded.months, decoded.days, decoded.microseconds],
                    [BigInt(c.months), BigInt(c.days), BigInt(c.microseconds)]);
                assert.deepEqual(toTytx(decoded, transport), wire);
            }
        });
    }

    for (const c of FIXTURES.invalid) {
        test(`invalid payload ${JSON.stringify(c.payload.slice(0, 30))}`, () => {
            const payload = Buffer.from(`TD:${c.payload}`);
            const ext = Buffer.concat([Buffer.from([0xc8, payload.length >> 8, payload.length & 0xff, 4]), payload]);
            for (const [data, transport] of [
                [`${c.payload}::TD`, null],
                [`${JSON.stringify({ a: `${c.payload}::TD` })}::JS`, null],
                [Uint8Array.from(ext), 'msgpack'],
            ]) {
                assert.throws(() => fromTytx(data, transport), { message: c.error });
            }
        });
    }

    for (const c of FIXTURES.documents) {
        test(`document ${c.name}`, () => {
            const value = build(c.value);
            for (const [transport, wire] of [[null, c.json], ['xml', c.xml], ['msgpack', bytes(c.msgpack)]]) {
                assert.deepEqual(toTytx(value, transport), wire);
                assert.deepEqual(fromTytx(wire, transport), value);
            }
            const record = JSON.parse(c.line);
            assert.deepEqual([...toTytxIter([value])], [record]);
            assert.deepEqual([...fromTytxIter([record])], [value]);
        });
    }

    test('xml element', () => {
        const { value, xml } = FIXTURES.xml_element;
        assert.equal(toTytx(build(value), 'xml'), xml);
        assert.deepEqual(fromTytx(xml, 'xml'), build(value));
    });

    test('query string', () => {
        const { value, qs } = FIXTURES.query_string;
        assert.equal(toTytx(build(value), null, { qs: true }), qs);
        assert.deepEqual(fromTytx(qs), build(value));
    });

    test('literal strings', () => {
        // ::T protects a literal string. XML adds it, the JSON encoder does not.
        assert.deepEqual(fromTytx('{"a":"1,0,0::TD::T"}::JS'), { a: '1,0,0::TD' });
        assert.equal(fromTytx(toTytx('1,0,0::TD', 'xml'), 'xml'), '1,0,0::TD');
        assert.deepEqual(fromTytx(toTytx({ a: '1,0,0::TD' }, 'msgpack'), 'msgpack'), { a: '1,0,0::TD' });
        assert.deepEqual(fromTytx(toTytx({ a: '1,0,0::TD' })), { a: new TimeDelta(1) });
    });

    test('a reader without TD gets the text', () => {
        const documents = [null, 'msgpack'].map(t => [t, toTytx({ a: new TimeDelta(1, -2, 3) }, t)]);
        const entry = SUFFIX_TO_TYPE.TD;
        delete SUFFIX_TO_TYPE.TD;
        try {
            for (const [transport, wire] of documents) {
                assert.deepEqual(fromTytx(wire, transport), { a: '1,-2,3::TD' });
            }
        } finally {
            SUFFIX_TO_TYPE.TD = entry;
        }
    });
});

describe('TimeDelta', () => {
    afterEach(() => _resetCustomTypes());

    test('distinct values', () => {
        assert.ok(!new TimeDelta(0, 1, 0).equals(new TimeDelta(0, 0, 86_400_000_000)));
        assert.ok(!new TimeDelta(1).equals(new TimeDelta(0, 30)));
        assert.ok(new TimeDelta().equals(new TimeDelta(0, 0, 0)));
        assert.ok(!new TimeDelta().equals(null));
    });

    test('a Number that can be rounded is refused', () => {
        assert.equal(new TimeDelta(0, 0, Number.MAX_SAFE_INTEGER).microseconds, 2n ** 53n - 1n);
        assert.equal(String(new TimeDelta(-0)), '0,0,0');
        for (const bad of [2 ** 53, -(2 ** 53), 1.5, NaN, Infinity, '1', null, true]) {
            assert.throws(() => new TimeDelta(0, bad, 0),
                { name: 'TypeError', message: 'TimeDelta days must be a BigInt or a safe integer' });
        }
    });

    test('component range', () => {
        for (const bad of [2n ** 63n, -(2n ** 63n) - 1n]) {
            assert.throws(() => new TimeDelta(0, 0, bad), RangeError);
        }
    });

    test('immutable', () => {
        const value = new TimeDelta(1);
        assert.throws(() => { value.months = 2n; }, TypeError);
        assert.equal(value.months, 1n);
    });

    test('untyped paths refuse it', () => {
        assert.throws(() => toTytx({ a: new TimeDelta(1) }, null, { raw: true }));
        assert.throws(() => toTytx({ a: new TimeDelta(1) }, 'msgpack', { raw: true }));
    });

    test('TD is reserved', () => {
        class Other {}
        assert.throws(() => registerType(Other, 'TD', String, () => new Other()),
            /'TD' is already registered for TimeDelta/);
        assert.equal(getRegisteredType('TD'), TimeDelta);
    });

    test('a registered subclass keeps its suffix', () => {
        class Pause extends TimeDelta {
            static tytxSuffix = 'PAUSE';
            toTytx() { return this.toString(); }
            static fromTytx(s) { return new Pause(...s.split(',').map(BigInt)); }
        }
        registerClass(Pause);
        for (const transport of [null, 'msgpack']) {
            const decoded = fromTytx(toTytx([new Pause(1), new TimeDelta(1)], transport), transport);
            assert.deepEqual(decoded.map(item => item.constructor), [Pause, TimeDelta]);
        }
    });

    test('bytes stay a native bin on MessagePack', () => {
        assert.deepEqual(toTytx(new Uint8Array([1]), 'msgpack'), new Uint8Array([0xc4, 1, 1]));
    });
});
