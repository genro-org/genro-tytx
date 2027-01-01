# How It Works

Technical details of the TYTX wire format and encoding rules.

> **Note**: You don't need to understand this to use TYTX. The middleware handles encoding/decoding automatically. This document is for those who want to understand the internals or implement TYTX in other languages.

## Wire Format Overview

TYTX encodes type information using `value::TYPE` suffixes:

```text
{"price":"100.50::N","date":"2025-01-15::D"}::JS
```

The `::JS` suffix marks the entire payload as TYTX-encoded JSON.

## Type Codes

### Encoded Types (non-native to JSON)

| Code | Name | Wire Format | Python | JavaScript |
|------|------|-------------|--------|------------|
| `N` | Numeric/Decimal | `"100.50::N"` | `Decimal("100.50")` | `Decimal("100.50")` |
| `D` | Date | `"2025-01-15::D"` | `date(2025, 1, 15)` | `Date` (midnight UTC) |
| `DHZ` | DateTime | `"2025-01-15T10:30:00.000Z::DHZ"` | `datetime(...)` | `Date` |
| `H` | Time (Hour) | `"10:30:00::H"` | `time(10, 30, 0)` | `Date` (epoch date) |
| `RAW` | Bytes | `"AAEC::RAW"` (base64) | `bytes` | `Uint8Array` |
| `TD` | Time Delta / Interval | `"1,0,0::TD"` (months, days, microseconds) | `TimeDelta(1, 0, 0)` | `TimeDelta` |

### Decode-only Types (native to JSON, used in XML)

| Code | Name | Wire Format | Python | JavaScript |
|------|------|-------------|--------|------------|
| `L` | Long/Integer | `"42::L"` | `int` | `number` |
| `R` | Real/Float | `"3.14::R"` | `float` | `number` |
| `B` | Boolean | `"1::B"` or `"0::B"` | `bool` | `boolean` |
| `T` | Text/String | `"hello::T"` | `str` | `string` |

> **Note**: `DH` (naive datetime) is deprecated but still decoded for backward compatibility.

## Encoding Rules

### JSON Format

1. **Scalars with special types** get the type suffix:

   ```text
   Decimal("100.50")  →  "100.50::N"
   date(2025, 1, 15)  →  "2025-01-15::D"
   ```

2. **Native JSON types** pass through unchanged:

   ```text
   "hello"  →  "hello"
   42       →  42
   True     →  true
   None     →  null
   ```

3. **Objects/Arrays** containing special types get `::JS` suffix:

   ```text
   {"price": Decimal("100.50")}  →  '{"price":"100.50::N"}::JS'
   [Decimal("1"), Decimal("2")]  →  '["1::N", "2::N"]::JS'
   ```

4. **Plain objects/arrays** (no special types) have no suffix:

   ```text
   {"name": "Widget", "qty": 5}  →  '{"name":"Widget","qty":5}'
   ```

### DateTime Serialization

All datetime values are serialized in UTC with millisecond precision:

```python
datetime(2025, 1, 15, 10, 30, 45, 123456)
# → "2025-01-15T10:30:45.123Z::DHZ"
# (microseconds truncated to milliseconds for JS compatibility)
```

Naive datetimes are treated as UTC:

```python
datetime(2025, 1, 15, 10, 30)  # no tzinfo
# → "2025-01-15T10:30:00.000Z::DHZ"
```

### Time Serialization

Time values include milliseconds only when non-zero:

```text
time(10, 30, 0)        →  "10:30:00::H"
time(10, 30, 0, 123000) →  "10:30:00.123::H"
```

## HTTP Transport

### MIME Types

| Format | Content-Type |
|--------|-------------|
| JSON | `application/vnd.tytx+json` |
| XML | `application/vnd.tytx+xml` |
| MessagePack | `application/vnd.tytx+msgpack` |

### Query String Encoding

Typed values in query strings use the same suffix format:

```text
?date=2025-01-15::D&price=100.50::N&active=1::B
```

### Header Encoding

Custom headers with `x-tytx-` prefix can carry typed values:

```text
x-tytx-timestamp: 10:30:00::H
x-tytx-expires: 2025-12-31::D
```

## XML Format

The XML transport wraps one value in `tytx_root`. A mapping such as
`{"price": {"value": Decimal("100.50")}}` produces a child element.
A string containing markup and a registered Bag both travel as escaped
text. The decoder unwraps the document and interprets TYTX once.

```python
from genro_tytx import from_tytx, to_tytx

for value in (None, "", "::NN", "42", "<b>A &amp; B</b>"):
    xml = to_tytx(value, transport="xml")
    assert from_tytx(xml, transport="xml") == value
```

An empty element represents an empty string. `::NN` represents null.
A literal `::NN` travels as `::NN::T`. See the [XML format reference](xml-format.md)
for attributes, child elements and examples in Python and JavaScript.

## MessagePack Format

MessagePack uses ExtType(42) for TYTX values:

```python
# ExtType structure
ExtType(42, b"N:100.50")  # Decimal
ExtType(42, b"D:2025-01-15")  # Date
```

## Decimal Library Detection

### Python

Python's `decimal.Decimal` is always available (stdlib).

### JavaScript/TypeScript

TYTX auto-detects decimal libraries in this order:

1. `big.js` (preferred)
2. `decimal.js`
3. Native `Number` (fallback - precision loss warning)

You can force a specific library:

```bash
TYTX_DECIMAL_LIB=big.js      # Force big.js
TYTX_DECIMAL_LIB=decimal.js  # Force decimal.js
TYTX_DECIMAL_LIB=number      # Force native Number
```

## Whitespace Handling

Decoders trim leading/trailing whitespace before processing:

```python
from_tytx('  {"price":"100::N"}::JS  ')
# Works correctly
```

## Error Handling

### Unknown Type Codes

Unknown suffixes are returned as strings:

```python
from_tytx('"something::UNKNOWN"')
# Returns: "something::UNKNOWN" (string)
```

### Invalid Values

Invalid values for a type code raise `TYTXDecodeError`:

```python
from_tytx('"not-a-date::D"')
# Raises TYTXDecodeError
```

## TYTX Base vs TYTX (Full)

| Feature | TYTX Base | TYTX |
|---------|:---------:|:----:|
| Scalar types (N, D, DHZ, H, B, L, R, T) | ✅ | ✅ |
| JSON / XML / MessagePack | ✅ | ✅ |
| HTTP middleware | ✅ | ✅ |
| Struct schemas (`@`) | ❌ | ✅ |
| XTYTX envelope | ❌ | ✅ |
| Pydantic integration | ❌ | ✅ |

**Use TYTX Base** when you only need scalar types and want a minimal footprint.
