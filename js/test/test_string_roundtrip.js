// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
// Top-level strings keep their type across JSON and XML (issues #43 and #73).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toTytx, fromTytx } from '../src/index.js';

const STRINGS = [
    '42', 'true', 'false', 'null', '1.5', '[1,2]', '{"a":1}',
    'hello', '', 'x::JS', 'say "hi"', '"q"', 'àè',
];
const NON_STRINGS = [42, 1.5, true, false, null, [1, 2], { a: 1 }, ['42', 'true'], { code: '42' }];
const TRANSPORTS = [null, 'json', 'xml'];

test('XML decodes one type suffix at the root, in leaves and in attributes', () => {
    for (const [wire, value] of [
        ['::NN', null], ['::NN::T', '::NN'], ['::NN::T::T', '::NN::T'],
        ['42::T', '42'], ['null::T', 'null'], ['', ''],
    ]) {
        assert.equal(fromTytx(`<tytx_root>${wire}</tytx_root>`, 'xml'), value);
        const item = fromTytx(`<item a="${wire}">${wire}</item>`, 'xml').item;
        assert.deepEqual(item, { attrs: { a: value }, value });
    }
});

test('XML encodes empty text, null and literal type markers distinctly', () => {
    assert.equal(fromTytx('<item/>', 'xml').item.value, '');
    const literal = 'a & <b>\r\n::NN';
    for (const value of [literal, { item: { attrs: { a: literal }, value: literal } }]) {
        assert.deepEqual(fromTytx(toTytx(value, 'xml'), 'xml'), value);
    }
    for (const [value, text] of [[null, '::NN'], ['::NN', '::NN::T'], ['::NN::T', '::NN::T::T']]) {
        const item = { item: { attrs: { a: value }, value } };
        const xml = toTytx(item, 'xml');
        assert.ok(xml.includes(`<item a="${text}">${text}</item>`));
        assert.deepEqual(fromTytx(xml, 'xml'), item);
        assert.ok(toTytx(value, 'xml').includes(`<tytx_root>${text}</tytx_root>`));
    }
    assert.match(toTytx({ item: { value: '' } }, 'xml'), /<item\s*\/>|<item><\/item>/);
});

for (const transport of TRANSPORTS) {
    test(`top-level strings round-trip (transport ${transport})`, () => {
        for (const value of STRINGS) {
            assert.strictEqual(fromTytx(toTytx(value, transport), transport), value);
        }
    });

    test(`string and number encode differently (transport ${transport})`, () => {
        assert.notEqual(toTytx('42', transport), toTytx(42, transport));
    });

    test(`non-string values keep round-tripping (transport ${transport})`, () => {
        for (const value of NON_STRINGS) {
            assert.deepStrictEqual(fromTytx(toTytx(value, transport), transport), value);
        }
    });
}

test('json wire of a top-level string is the JSON-quoted string, quoted again', () => {
    assert.equal(toTytx('42', 'json'), '""42""');
    assert.equal(toTytx(42, 'json'), '"42"');
    assert.strictEqual(fromTytx('""42""', 'json'), '42');
});
