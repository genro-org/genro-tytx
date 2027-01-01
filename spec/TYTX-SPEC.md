# TYTX Protocol Specification v0.7.2

**TYTX** (Typed Text) is a protocol for transmitting typed scalar values over text-based formats (JSON, XML) and binary formats (MessagePack).

## 1. Core Concept

TYTX extends JSON/XML by adding type suffixes to string values that represent non-native types. The suffix format is:

```
value::SUFFIX
```

Where `SUFFIX` is a type code made of uppercase ASCII letters (§2.5).

## 2. Type Codes

### 2.1 Non-Native Types (JSON)

These types are NOT native to JSON and MUST be encoded with type suffixes:

| Suffix | Type | Format | Example |
|--------|------|--------|---------|
| `N` | Decimal | Arbitrary precision number as string | `"100.50::N"` |
| `D` | Date | ISO 8601 date (YYYY-MM-DD) | `"2025-01-15::D"` |
| `DHZ` | DateTime | ISO 8601 datetime with milliseconds and Z suffix | `"2025-01-15T10:30:00.000Z::DHZ"` |
| `H` | Time | ISO 8601 time with milliseconds (HH:MM:SS.sss) | `"10:30:00.000::H"` |
| `RAW` | Bytes | Standard base64 (RFC 4648, padded) | `"AAEC::RAW"` |
| `TD` | Time Delta / Interval | Signed integers `months,days,microseconds` (§6.9) | `"1,0,0::TD"` |

### 2.2 Native Types (for XML and interop)

These types ARE native to JSON but need encoding in XML (where everything is string):

| Suffix | Type | Format | Example |
|--------|------|--------|---------|
| `L` | Integer (Long) | Decimal integer string | `"42::L"` |
| `R` | Real (Float) | Decimal floating point string | `"3.14159::R"` |
| `B` | Boolean | "true" for true, "false" for false | `"true::B"` |
| `T` | Text | Plain string (rarely used) | `"hello::T"` |
| `NN` | None/Null | Explicit null value | `"::NN"` |

### 2.3 Structure Types

These suffixes indicate structured data formats:

| Suffix | Type           | Format                  | Example                               |
|--------|----------------|-------------------------|---------------------------------------|
| `JS`   | JSON Structure | JSON with typed values  | `{"price":"100::N"}::JS`              |
| `QS`   | Query String   | Key=value pairs or list | `alfa=33::L&date=2025-01-15::D::QS`   |

### 2.4 Deprecated Suffixes

| Suffix | Replacement | Notes |
|--------|-------------|-------|
| `DH` | `DHZ` | Still accepted on decode, never emitted |

### 2.5 Registered Types and Reserved Codes

TYTX ships the codes above and nothing else. Any other type reaches the wire
through the registry (`register_type` / `register_class` in Python,
`registerType` / `registerClass` in JavaScript), which the owning package
calls at its own import time. Registration binds one class to one code.

**Code grammar.** A code is one or more uppercase ASCII letters (`[A-Z]+`,
matched against the whole string); there is no length limit, so a longer code
can be chosen for clarity. Registration refuses anything else. The grammar
rules out `:`, so a code can never be confused with the `::` separator or with
the `:` that splits the MessagePack ext-4 payload (§6.2).

**Codes reserved by consumers.** These codes are not built into TYTX; they are
listed here so nobody else claims them.

| Code | Class | Registered by |
|------|-------|---------------|
| `X` | `Bag` and its subclasses | genro-bag (Python) and genro-bag-js |
| `BAG` | legacy `gnr.core.gnrbag.Bag` | genropy-asgi |

**Lookup: exact type first, then the nearest registered ancestor.** The
encoder looks a value up by its exact class (`type(value)` in Python, the
first prototype in JavaScript). If that class is not registered, it walks the
ancestors (the MRO in Python, the prototype chain in JavaScript) and uses the
nearest class registered through `register_type` / `register_class`
(`registerType` / `registerClass`). An unregistered subclass therefore
travels under its registered ancestor's code, and its payload is written by
the serializer (for `register_class`, the subclass's own `to_tytx`). Decoding
goes through the ancestor's deserializer. Built-in types keep the exact-type
rule: a subclass of `Decimal` or `datetime` is not matched. A class cannot be
registered under a code already owned by another class.

**Subtype dictionaries.** TYTX keeps one dictionary per code:
`set_subtype_dict(suffix, dict)` stores it, replacing the previous one, and
`get_subtype_dict(suffix)` returns it, or `{}` if none was set (JavaScript:
`setSubtypeDict` / `getSubtypeDict`). TYTX never reads it and checks nothing.
The type that owns the code decides its content and uses it in its own
serializer and deserializer to carry the concrete class. Whoever adds a
subclass calls `register_subtype(suffix, cls, name=None)` (JavaScript:
`registerSubtype(suffix, cls, name)`): it adds `cls` under `name`, by default
the class name, identical in both languages. Registering the same class under
the same name again is accepted; a name owned by another class is an error.
Each language registers its own class; the two meet on the name. For `X`,
genro-bag maps the symbolic class name (`Bag`, `SourceBag`, ...) to the class
and writes it in the Bag payload as `__cls`; the value syntax does not change.

**The payload is opaque.** TYTX hands the serializer's output to the wire and
the wire's text to the deserializer, verbatim. An empty payload is legal:
`"::X"` decodes to whatever the `X` deserializer makes of `""` (an empty
`Bag`). The decoder rebuilds the instance from the text alone: a class that
needs runtime context (a `SourceBag` needs its builder) is rebuilt detached,
and the consumer binds it afterwards.

**Unknown codes are not errors.** A string whose code is not registered on the
receiving side comes back untouched, on every transport (§3.5, §6.2). A
consumer that uses `"::CODE"` strings as structural markers inside its own
format — the Bag row format marks a branch node with `"::X"` — must take its
structure from its own data (the rows), never from whether hydration
happened. An unknown branch marker therefore leaves the hierarchy intact and
the children under their parent; that requirement belongs to the consumer's
decoder, not to TYTX.

**Old payloads.** A `"::X"` marker says only "this branch is a Bag". The
concrete class travels inside the Bag payload (`__cls`), not in the code.
A payload written without `__cls` decodes to plain Bags.

**MessagePack.** Registered types travel as ext-4 values (§6.2), next to the
native extensions for Decimal, date, time and the Timestamp for datetime;
strings are not rescanned. A literal `"::CODE"` string inside a MessagePack
map arrives as a string, even for a registered code, whereas the JSON path
hydrates it.

## 3. JSON Format

### 3.1 Structure Marker

When encoding a dict or list containing typed values, the entire JSON string is suffixed with `::JS`:

```
{"price":"100.50::N","date":"2025-01-15::D"}::JS
```

The `::JS` marker indicates:
- The JSON contains typed values that need hydration
- Decoders MUST recursively process all string values looking for type suffixes

### 3.2 Scalar Values

When encoding a single typed value (not wrapped in dict/list), NO `::JS` suffix is added:

```
"2025-01-15::D"
```

### 3.3 Encoding Rules

1. **Typed scalars at root**: Return `"value::SUFFIX"` (no `::JS`)
2. **Dict/List with typed values**: Return `{...}::JS` or `[...]::JS`
3. **Dict/List without typed values**: Return plain JSON (no suffix)
4. **Native JSON types** (bool, int, float, str, null): Pass through unchanged

### 3.4 Decoding Rules

1. Check if string ends with a valid type suffix (`::N`, `::D`, `::DHZ`, `::H`, `::JS`, etc.)
2. If ends with `::JS`:
   - Remove the `::JS` suffix
   - Parse as JSON
   - Recursively hydrate all string values containing `::`
3. If ends with a scalar type suffix (`::N`, `::D`, etc.):
   - Parse as JSON (result is a string like `"2025-01-15::D"`)
   - Hydrate the string value
4. If no valid type suffix: Parse as plain JSON

### 3.5 Hydration Algorithm

For each string value in the parsed JSON:

```
function hydrate(value):
    if value is not string:
        if value is dict:
            return {k: hydrate(v) for k, v in value}
        if value is list:
            return [hydrate(item) for item in value]
        return value

    if "::" not in value:
        return value

    idx = value.rfind("::")
    raw_value = value[:idx]
    suffix = value[idx+2:]

    if suffix not in KNOWN_SUFFIXES:
        return value  # Unknown suffix, return as-is

    return deserialize(raw_value, suffix)
```

## 4. XML Format

### 4.1 Transport document

The Python, JavaScript and Rust XML transports wrap one value in `tytx_root`.
The XML encoder first selects the representation from the input value, before
serializing it. The XML fragment produced by `to_xml` / `toXml` is the content
of the wrapper. The transport adds the declaration and wrapper.

| Input | Content of `tytx_root` |
| --- | --- |
| A single-key mapping `{tag: {value: ...}}` with optional `attrs` | One XML element named `tag` |
| Any other value, including a registered Bag | Typed text as XML character data (§4.2) |

The characters in a string never select the representation. A Bag's node
values and attributes belong to its typed payload, including the `::X` suffix.
They do not become XML elements or XML attributes.

### 4.2 Typed text

For XML-compatible input, use ordinary TYTX encoding with the scalar rules
in §4.6. Apply these rules to a scalar at the root, in an element or in an
attribute. They do not rewrite the contents of a serialized Bag, list or
other compound payload. Escape the complete text once, including any literal
entity references. Callers supply the original data.

| Character in the TYTX payload | XML spelling |
| --- | --- |
| `&` | `&amp;` |
| `<` | `&lt;` |
| `>` | `&gt;` |
| Carriage return (U+000D) | `&#13;` |

Escaping `>` protects the sequence `]]>`. The character reference for a
literal carriage return preserves it across XML line-ending normalization.
After XML parsing, the wrapper must have no element children and its text
must equal the original TYTX payload exactly.

### 4.3 Explicit elements

Each element has the form `{tag: {"attrs": {...}, "value": ...}}`.
The encoder accepts an omitted `attrs` mapping. Use a nonempty ordered list
of element mappings for children, even for one child. For a leaf, the XML
serializer writes the TYTX value as text. It quotes and escapes typed
attributes separately. For example, an integer attribute uses `123::L`.

### 4.4 Encoding rules

1. Select the representation in §4.1.
2. Emit either the escaped payload from §4.2 or the element from §4.3.
3. Insert that fragment directly into the wrapper. Escaping the fragment a
   second time would change its text or turn the element into text.

### 4.5 Decoding rules

1. Parse XML once. The XML parser resolves character and entity references.
2. For a text-only `tytx_root`, pass the parsed text to the ordinary TYTX
   decoder exactly once. Never interpret a returned string as another
   encoded value or unescape XML again.
3. For an element inside `tytx_root`, or a bare element, decode its attributes
   and leaf text with TYTX. Return `{tag: {"attrs": {...}, "value": ...}}`.
4. A single child decodes as one element mapping. Multiple children decode
   as a list in document order, including repeated tag names.

### 4.6 Empty elements and literal type markers

| Element on the wire | Decoded value |
| --- | --- |
| `<item/>` or `<item></item>` | Empty string |
| `<item>::NN</item>` | Null |
| `<item>::NN::T</item>` | Literal string `::NN` |
| `<item>::NN::T::T</item>` | Literal string `::NN::T` |
| `<item>"null"</item>` | Literal string `null` |
| `<item>::X</item>` | Empty Bag when the Bag type is registered (§2.5) |

Write null as `::NN`. An empty string in an explicit leaf produces an empty
element. At the transport root and in attributes, the encoder writes the
ordinary quoted empty string `""`. Both `""` and empty character data
decode to the empty string. The ordinary TYTX token `null` still decodes to null.

When a scalar string contains `::`, append one `::T` to the original text
before XML escaping. Otherwise retain ordinary JSON string quoting, so
`"42"` stays text. Only the final type suffix is interpreted. For example,
`<tytx_root>::NN::T</tytx_root>` decodes to the literal string `::NN`.

Registered types own their payloads. A Bag branch uses the marker `::X`
inside its parent's rows. A standalone empty Bag serializes as
`{"rows":[]}::X`. The XML transport preserves both representations.

### 4.7 Encoding example

The string `<b>A &amp; B</b>` contains a literal entity reference. Its ordinary
TYTX encoding includes the surrounding JSON quotes. The XML transport emits:

```xml
<?xml version="1.0" ?><tytx_root>"&lt;b&gt;A &amp;amp; B&lt;/b&gt;"</tytx_root>
```

The decoded string is exactly `<b>A &amp; B</b>`.

### 4.8 Structured example

```python
from decimal import Decimal
from genro_tytx import to_tytx

data = {"order": {"attrs": {"id": 123}, "value": [
    {"item": {"value": "A & B"}},
    {"total": {"value": Decimal("35.5")}},
]}}
xml_string = to_tytx(data, transport="xml")
```

```xml
<?xml version="1.0" ?><tytx_root><order id="123::L"><item>"A &amp; B"</item><total>35.5::N</total></order></tytx_root>
```

The Python decoder returns:

```python
{"order": {"attrs": {"id": 123}, "value": [
    {"item": {"attrs": {}, "value": "A & B"}},
    {"total": {"attrs": {}, "value": Decimal("35.5")}},
]}}
```

## 5. Query String Format (QS)

### 5.1 Overview

The QS format provides a compact representation for flat data structures in URL query strings. It supports two modes:

- **Object mode**: Key=value pairs for flat dictionaries
- **Array mode**: Values without `=` for lists

### 5.2 Object Mode

When encoding a flat dictionary, each key-value pair is serialized with TYTX type suffixes:

```
alfa=33::L&date=2025-01-15::D&price=100.50::N::QS
```

Decodes to:

```python
{"alfa": 33, "date": date(2025, 1, 15), "price": Decimal("100.50")}
```

### 5.3 Array Mode

When encoding a list of strings, values are joined with `&`:

```
alfa&beta&gamma::QS
```

Decodes to:

```python
["alfa", "beta", "gamma"]
```

### 5.4 Mixed Mode Error

Mixing items with and without `=` is not allowed:

```
alfa&beta=2::QS  # ERROR: mixed items
```

For complex structures, use `::JS` embedded in the query string.

### 5.5 Encoding

```python
# Python
to_tytx({"alfa": 33, "date": date(2025, 1, 15)}, qs=True)
# 'alfa=33::L&date=2025-01-15::D::QS'

to_tytx(["alfa", "beta", "gamma"], qs=True)
# 'alfa&beta&gamma::QS'
```

```javascript
// JavaScript
toTytx({alfa: 33, date: new Date(Date.UTC(2025, 0, 15))}, null, {qs: true});
// 'alfa=33::L&date=2025-01-15::D::QS'
```

### 5.6 Decoding

The `::QS` suffix is automatically detected by `from_tytx`:

```python
from_tytx("alfa=33::L&date=2025-01-15::D::QS")
# {"alfa": 33, "date": date(2025, 1, 15)}
```

## 6. MessagePack Format

Typed values are carried as MessagePack **extension types** — no type suffixes,
no string walk on decode. Native JSON types (string, int, float, bool, null,
arrays, maps) travel as native MessagePack types.

### 6.1 Extension Types

| Ext code | Type | Payload (UTF-8) |
|----------|------|-----------------|
| `-1` | datetime | MessagePack native Timestamp (tz-aware UTC) |
| `1` | Decimal | decimal string, e.g. `"100.50"` |
| `2` | date | ISO `"YYYY-MM-DD"` |
| `3` | time | ISO `"HH:MM:SS.ffffff"` |
| `4` | `TD` and registered custom types | `"SUFFIX:serialized"`, split at the **first** `:` |

Bytes (`RAW`) need no extension: they are the MessagePack native `bin` type,
with no base64 (§6.8).

### 6.2 Custom Types (ext 4)

A type registered via `register_type` / `register_class` is packed as ext 4
with payload `f"{suffix}:{serializer(obj)}"`. On decode, the suffix is looked
up in the receiver's registry; if the receiver does not know the suffix, the
value degrades to the string `"serialized::SUFFIX"` — the same pass-through
an unknown suffix gets on the JSON path.

`TD` is a built-in type, but it uses ext 4 with the payload `"TD:1,0,0"`. A
reader without `TD` then gets the string `"1,0,0::TD"`, as on the JSON path. A
new extension code would give an unreadable value there.

Limitation: the packer only consults the type hooks for values it cannot
serialize natively, so a registered custom type subclassing dict/list/str is
carried natively and loses its type (same limitation as the JSON path).

## 6. Value Serialization

### 6.1 Decimal (N)

- Serialize: `str(value)` - Preserve full precision
- Example: `Decimal("100.50")` -> `"100.50"`
- Example: `Decimal("1E+10")` -> `"1E+10"`

### 6.2 Date (D)

- Serialize: ISO 8601 date format `YYYY-MM-DD`
- Example: `date(2025, 1, 15)` -> `"2025-01-15"`

### 6.3 DateTime (DHZ)

**IMPORTANT**: TYTX always serializes datetime as DHZ (UTC) for cross-language compatibility.

#### Precision

- **Encoding**: Millisecond precision (3 decimal places)
- **Format**: `YYYY-MM-DDTHH:MM:SS.sssZ::DHZ`
- **Example**: `datetime(2025, 1, 15, 10, 30, 45, 123456)` → `"2025-01-15T10:30:45.123Z::DHZ"`

**Note**: Microseconds are truncated to milliseconds during encoding. This ensures cross-language compatibility since JavaScript `Date` has millisecond precision.

#### The Problem

Python distinguishes between:
- **Naive datetime**: `datetime(2025, 1, 15, 10, 30)` - no timezone information
- **Aware datetime**: `datetime(2025, 1, 15, 10, 30, tzinfo=timezone.utc)` - with timezone

JavaScript `Date` is **always internally UTC**. When JS receives a datetime string without a `Z` suffix, it interprets it as **local time** and converts to UTC based on the system's timezone. This breaks cross-language roundtrips.

#### The Solution

- **Serialization**: Always `DHZ` (UTC) with millisecond precision, even for Python naive datetimes
- **Naive datetime**: Use `isoformat(timespec="milliseconds")` + `Z`
- **Aware datetime**: Convert to UTC, use `isoformat(timespec="milliseconds")`
- **Deserialization**: Returns aware datetime with UTC timezone (accepts both 3 and 6 decimal places)

#### Roundtrip Equality

When comparing values in roundtrip tests, these are considered **semantically equivalent**:

| Original (Python) | After Roundtrip |
|-------------------|-----------------|
| `datetime(2025, 1, 15, 10, 30)` (naive) | `datetime(2025, 1, 15, 10, 30, tzinfo=UTC)` (aware) |

They represent the same instant in time (assuming naive datetime was implicitly UTC).

#### Language Support

| Language | Supports Naive | Notes |
|----------|----------------|-------|
| Python | ✅ Yes | `datetime` without `tzinfo` |
| JavaScript | ❌ No | `Date` is always UTC internally |
| TypeScript | ❌ No | Same as JavaScript |
| Rust | ❌ No | `chrono::DateTime<Utc>` requires timezone |

Since JavaScript is the most common target for TYTX (browsers, Node.js), the protocol defaults to UTC-safe serialization.

#### Backward Compatibility

The `::DH` type code is still supported in **deserialization** for backward compatibility with existing data. However, it is **never used in serialization**.

### 6.4 Time (H)

- Serialize: ISO 8601 time format `HH:MM:SS.sss` (millisecond precision)
- Example: `time(10, 30, 0)` -> `"10:30:00.000"`
- Example: `time(10, 30, 0, 123000)` -> `"10:30:00.123"`

### 6.5 Boolean (B)

- Serialize: `"true"` for true, `"false"` for false
- Deserialize: `"true"` -> true, `"false"` -> false

### 6.6 Integer (L)

- Serialize: Decimal string representation
- Example: `42` -> `"42"`
- Example: `-1000000` -> `"-1000000"`

### 6.7 Float (R)

- Serialize: String representation
- Example: `3.14159` -> `"3.14159"`

### 6.8 Bytes (RAW)

- Python `bytes`, JavaScript `Uint8Array` (Node's `Buffer` is one).
- JSON and XML: standard base64 (RFC 4648, with padding) under `::RAW`, in
  text content and in attributes alike: `"AAEC::RAW"`. Empty bytes are
  `"::RAW"`. A payload that is not valid base64 is a decode error.
- MessagePack: the native `bin` type, no base64, no extension code.
- Round trip is byte-identical in both directions and both languages.
- Intended for small binary values carried inside a message (a signature, a
  token, a thumbnail). Not for files: base64 costs one third more and goes
  through the JSON parser; files stay on HTTP.
- Exact-type lookup applies: `bytearray` and `memoryview` are not `RAW`.

### 6.9 Time Delta / Interval (TD)

A `TD` value has three signed integer components: months, days and
microseconds, in this order. The components are independent. TYTX never
converts one component into another one and never rounds.

- One month is not 30 days. Its length depends on the calendar.
- One day is not 24 hours. `"0,1,0::TD"` and `"0,0,86400000000::TD"` are
  different values.
- The signs are independent. `"0,1,-1::TD"` is one day minus one microsecond.
- `"0,0,0::TD"` is an interval of zero. It is not null.

Date arithmetic, order, normalization and display belong to the consumer.

#### Payload

```
payload   = component "," component "," component
component = "0" | ["-"] digit1-9 *18(digit)
```

| Interval | Text |
|----------|------|
| One month | `1,0,0::TD` |
| 30 minutes | `0,0,1800000000::TD` |
| One day minus one microsecond | `0,1,-1::TD` |
| Minus one month plus 31 days | `-1,31,0::TD` |

**Range.** Each component is a signed 64-bit integer, from
-9223372036854775808 to 9223372036854775807. A value out of this range is an
error when you create it and when you decode it. A consumer with a smaller
range must check it. For example, a PostgreSQL `interval` has 32-bit months
and days.

**Canonical text.** Each value has one text only. The payload has ASCII digits
and `-`. A `+` sign, `-0`, a leading zero, a space, a fraction, an exponent or
an empty component is not canonical. The encoder writes only canonical text.
The decoder accepts only canonical text. A decoded payload is thus encoded
again with the same bytes.

**Malformed payload.** The decoder raises an error, as for `RAW`. It does not
return the string and does not return a partial value. The message is the same
in each language:

- `TD payload is not canonical 'months,days,microseconds': '<payload>'`
- `TimeDelta <component> is out of the signed 64-bit range: <value>`

#### Language values

| Language | Value | Components |
|----------|-------|------------|
| Python | `genro_tytx.TimeDelta` | `int` |
| JavaScript | `TimeDelta` | `BigInt` |
| Rust | `genro_tytx::TimeDelta` | `i64` |

The lookup uses the exact type, as for the other built-in types. The raw paths
(`raw=True`, `json_dumps`) refuse the value: raw data has no suffix.

**Python `datetime.timedelta`.** TYTX does not encode it: `to_tytx` raises
`TypeError`. A `timedelta` has no months. It also normalizes its fields, so
`timedelta(hours=24)` equals `timedelta(days=1)`. The caller must decide if a
day is a calendar day:

```python
# Elapsed time only: 24 hours stay 24 hours.
TimeDelta(microseconds=td // timedelta(microseconds=1))

# The days of the timedelta become calendar days.
TimeDelta(days=td.days, microseconds=td.seconds * 10**6 + td.microseconds)
```

The second form gives `0,0,86399999999` for
`timedelta(days=1, microseconds=-1)`: the original signs are already lost. In
the other direction, a value with months has no `timedelta`, and a `timedelta`
has a limit of 999999999 days.

**JavaScript.** See `js/TYTX-JS-SPEC.md` for the `Number` and
`Temporal.Duration` limits.

#### Compatibility

- **Older readers.** A reader without `TD` returns the string `"1,0,0::TD"`
  unchanged on JSON, XML, MessagePack and record streams (§2.5).
- **Registered codes.** `TD` is now a built-in code. A package that registers
  its own class under `TD` gets the error "already registered". It must use
  another code.
- **Literal strings.** A string that ends with `::TD` was not changed by older
  readers. It is now decoded, or it is an error if the payload is malformed
  (§9.2). To keep it as text on JSON, append `::T`: `"1,0,0::TD::T"` gives the
  string `"1,0,0::TD"`. The XML encoder does this (§4.6). MessagePack does not
  examine strings.
- **Date, time and datetime.** `D`, `H` and `DHZ` do not change.

#### Shared fixtures

`test-cross-language/td_fixtures.json` holds the wire text, the MessagePack
bytes and the error message of each case. The Python, JavaScript and Rust
tests read the same file. The components are strings there, because a JSON
number loses precision in JavaScript.

## 7. API Functions

### 7.1 Core API

| Function | Input | Output | Notes |
|----------|-------|--------|-------|
| `to_tytx(value, transport=None)` | Any value | Encoded data | Default: JSON string |
| `from_tytx(data, transport=None)` | Encoded data | Native value | Auto-detect or specify |

### 7.2 Transport Parameter

| Transport | Encode Output | Decode Input |
|-----------|--------------|--------------|
| `None` (default) | JSON string with `::JS` | JSON string |
| `"json"` | JSON string with `::JS` | JSON string |
| `"xml"` | XML string | XML string |
| `"msgpack"` | bytes | bytes |

**XML Input/Output:**
- Input: Dict with `{"tag": {"attrs": {}, "value": ...}}`
- Output: Same structure

### 7.3 HTTP Utilities (language-specific)

**JavaScript:**

| Function | Description |
|----------|-------------|
| `fetchTytx(url, options)` | Fetch wrapper with TYTX encoding/decoding |
| `getTransport(contentType)` | Detect transport from Content-Type header; `'jsonl'` for JSON Lines (§7.4), checked before `'json'` |

### 7.4 Iterables of Records (JSON Lines)

| Function | Input | Output |
|----------|-------|--------|
| `to_tytx_iter(records)` | Iterable of objects | Iterator of JSON-ready objects |
| `from_tytx_iter(records)` | Iterable of parsed objects | Iterator of typed objects |

JavaScript: `toTytxIter` / `fromTytxIter`. A sync source gives an iterator; an
async source (`__aiter__` in Python, `Symbol.asyncIterator` in JavaScript)
gives an async iterator. Records are processed one at a time.

**Encoding.** Every value that is not JSON-native becomes `"serialized::CODE"`,
at any depth inside objects and lists, as in §3.3. A registered type is
matched before the object/list check. No `::JS` marker is added: each record
is plain JSON.

**Decoding.** Every string ending with a registered `::CODE` becomes its typed
value, as in §3.5. Everything else passes unchanged, including strings with an
unknown code.

**TYTX Lines.** A stream of records is JSON Lines: UTF-8, one encoded record
per line, separated by `\n`. JSON escapes newlines inside strings, so a record
never spans lines. Any JSONL reader can read it; typed values then remain
strings. Splitting into lines, CRLF, chunk boundaries and malformed lines are
the JSONL reader's and writer's concern, not TYTX's.

Over HTTP: `Content-Type: application/jsonl` plus `X-TYTX-Transport: jsonl`.
`application/jsonl` is in common use but is not in the IANA registry.

**Completeness.** A stream that stops early looks like a complete one, and the
status is sent before the first record. TYTX adds no metadata records to the
stream: reporting errors after the headers, or the expected record count, is
the application's concern.

## 8. Examples

### 8.1 JSON Encoding Examples

```python
# Dict with typed values
to_tytx({"price": Decimal("100.50")})
# '{"price":"100.50::N"}::JS'

# Scalar typed value
to_tytx(date(2025, 1, 15))
# '"2025-01-15::D"'

# Dict without typed values
to_tytx({"name": "test", "count": 42})
# '{"name":"test","count":42}'

# Nested structure
to_tytx({
    "invoice": {
        "total": Decimal("999.99"),
        "items": [
            {"price": Decimal("100.00")},
            {"price": Decimal("200.00")}
        ]
    }
})
# '{"invoice":{"total":"999.99::N","items":[{"price":"100.00::N"},{"price":"200.00::N"}]}}::JS'
```

### 8.2 JSON Decoding Examples

```python
# Dict with typed values
from_tytx('{"price":"100.50::N"}::JS')
# {"price": Decimal("100.50")}

# Scalar typed value
from_tytx('"2025-01-15::D"')
# date(2025, 1, 15)

# Plain JSON (no typed values)
from_tytx('{"name":"test"}')
# {"name": "test"}
```

### 8.3 XML Examples

```python
# Encoding
to_xml({
    "order": {
        "attrs": {"id": 123},
        "value": {
            "total": {"attrs": {}, "value": Decimal("100.50")}
        }
    }
})
# '<order id="123::L"><total>100.50::N</total></order>'

# Decoding
from_xml('<order id="123::L"><total>100.50::N</total></order>')
# {
#     "order": {
#         "attrs": {"id": 123},
#         "value": {"total": {"attrs": {}, "value": Decimal("100.50")}}
#     }
# }
```

## 9. Implementation Notes

### 9.1 Suffix Detection

When checking for type suffix:
1. Find the LAST occurrence of `::`
2. Extract the suffix after `::`
3. Check if suffix is in the known suffix registry
4. If unknown suffix, treat as plain string

### 9.2 Escaping

Strings containing `::` followed by a valid type code will be incorrectly interpreted as typed values. This is by design - such strings should be rare in practice.

### 9.3 Null Values

- JSON `null` passes through unchanged
- No TYTX encoding for null

### 9.4 Empty Values

- Empty string `""` passes through unchanged
- Empty dict `{}` and empty list `[]` pass through unchanged

### 9.5 DateTime Roundtrip

Due to the UTC normalization and millisecond precision, datetime roundtrips may change:

1. **Timezone representation**: Naive → Aware (UTC)
2. **Microsecond precision**: Truncated to milliseconds

```python
# Input (naive with microseconds)
original = datetime(2025, 1, 15, 10, 30, 45, 123456)

# After roundtrip (aware UTC, milliseconds only)
result = datetime(2025, 1, 15, 10, 30, 45, 123000, tzinfo=timezone.utc)

# These are semantically equivalent (within millisecond precision)
# but not equal in Python: original != result
# Use timestamp comparison with millisecond tolerance:
# abs(original.timestamp() - result.timestamp()) < 0.001
```

### 9.6 HTTP Transport

When transmitting TYTX payloads over HTTP, the Content-Type header identifies the protocol.

#### MIME Types

| Format | Standard MIME | TYTX MIME |
|--------|---------------|-----------|
| JSON | `application/json` | `application/vnd.tytx+json` |
| XML | `application/xml` | `application/vnd.tytx+xml` |
| MessagePack | `application/msgpack` | `application/vnd.tytx+msgpack` |

#### Example HTTP Request

```http
POST /api/invoice HTTP/1.1
Content-Type: application/vnd.tytx+json
Accept: application/vnd.tytx+json

{"total":"999.99::N","date":"2025-01-15::D"}::JS
```

Note: The body is valid JSON (parseable by standard parsers), but contains TYTX type suffixes that require hydration.

## 10. Version History

| Version | Changes |
|---------|---------|
| 0.7.2 | `TD` Time Delta / Interval type with independent months, days and microseconds (§6.9) |
| 0.7.1 | `RAW` bytes type (base64 on JSON/XML, native bin on MessagePack, §6.8). Registered types: code grammar (`[A-Z]+`), exact-type lookup with per-subclass codes, reserved `X` / `XS` / `BAG`, unknown-code and empty-payload rules (§2.5) |
| 0.7.0 | Scalar values without `::JS` suffix; MessagePack simplified; XML attrs/value structure |
| 0.6.x | Initial release with `::JS` for all typed outputs |

---

**Copyright 2025 Softwell S.r.l. - Apache License 2.0**
