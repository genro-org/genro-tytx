# XML Format Reference

The XML transport wraps one value in `tytx_root`. Python, JavaScript and
Rust share the [TYTX XML contract](https://github.com/genro-org/genro-tytx/blob/main/spec/TYTX-SPEC.md#4-xml-format).

## Basic Structure

Use `to_tytx(value, transport="xml")` for a complete document. Python's
`to_xml(value)` returns only the fragment that belongs inside the wrapper.
An explicit XML element is a single-key mapping with a required `value` and
optional `attrs`. Other inputs, including registered Bags, travel as text.

```python
from decimal import Decimal
from genro_tytx import from_tytx, from_xml, to_tytx, to_xml

price = {"price": {"value": Decimal("100.50")}}
assert to_xml(price) == "<price>100.50::N</price>"
document = to_tytx(price, transport="xml")
assert from_tytx(document, transport="xml")["price"]["value"] == Decimal("100.50")
```

## XML Entities

Pass the original string. The encoder escapes the TYTX payload once and the
XML parser resolves the references once. A literal `&amp;` travels as
`&amp;amp;` and returns as the original five characters.

```python
text = "<b>A &amp; B</b>"
xml = to_tytx(text, transport="xml")
assert '<tytx_root>"&lt;b&gt;A &amp;amp; B&lt;/b&gt;"</tytx_root>' in xml
assert from_tytx(xml, transport="xml") == text
```

## Nested Structures

Supply children as an ordered list of element mappings, including when
there is only one child. Repeat the tag name to produce repeated elements.

```python
order = {"order": {"attrs": {"id": 123}, "value": [
    {"item": {"value": "A & B"}},
    {"item": {"value": None}},
]}}
fragment = to_xml(order)
assert fragment == '<order id="123::L"><item>"A &amp; B"</item><item>::NN</item></order>'
```

## Decoded Structure

The decoder unwraps `tytx_root` and decodes the text or the enclosed
element once. A bare element keeps its tag. One child decodes as a mapping
and multiple children as an ordered list.

```python
assert from_xml(fragment)["order"]["value"][1]["item"]["value"] is None
assert from_xml('<item price="10::L"/>') == {"item": {"attrs": {"price": 10}, "value": ""}}
assert from_xml("<item>::NN::T</item>")["item"]["value"] == "::NN"
```

## Wire Format

| XML | Decoded value |
| --- | --- |
| `<item/>` | Empty string |
| `<item>::NN</item>` | Null |
| `<item>::NN::T</item>` | Literal string `::NN` |
| `<item>::NN::T::T</item>` | Literal string `::NN::T` |
| `<item>"null"</item>` | Literal string `null` |
| `<item>::X</item>` | Empty Bag with the Bag type registered |

Scalar strings containing `::` acquire one trailing `::T` automatically.
The same rule applies to attributes. An empty leaf has no character data.
At the transport root or in an attribute, the empty string is encoded as
`""`. A standalone empty Bag supplies its own payload, `{"rows":[]}::X`.

## JavaScript/TypeScript

```javascript
import { fromTytx, toTytx } from '@genrojs/tytx';

const item = { item: { attrs: { id: 123 }, value: '::NN' } };
const xml = toTytx(item, 'xml');
const decoded = fromTytx(xml, 'xml');
console.assert(decoded.item.value === '::NN');
console.assert(decoded.item.attrs.id === 123);
```
