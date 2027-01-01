# Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
"""Tests for TimeDelta, the value of the TD suffix.

test-cross-language/td_fixtures.json holds the cases. js/test/test_timedelta.js
and genro-tytx-rs tests/test_timedelta.rs read the same file.
"""

import copy
import json
import pickle
from datetime import date, timedelta
from pathlib import Path

import pytest

import genro_tytx.encode as encode_module
from genro_tytx import (
    TimeDelta,
    from_tytx,
    from_tytx_iter,
    register_class,
    register_type,
    to_tytx,
    to_tytx_iter,
)
from genro_tytx.registry import CUSTOM_TYPES, SUFFIX_TO_TYPE, TYPE_REGISTRY

FIXTURES = json.loads(
    (Path(__file__).parent.parent / "test-cross-language" / "td_fixtures.json").read_text("utf-8")
)
VALID = FIXTURES["valid"]
XML_ROOT = '<?xml version="1.0" ?><tytx_root>{}</tytx_root>'


def case_value(case):
    return TimeDelta(int(case["months"]), int(case["days"]), int(case["microseconds"]))


def build(spec):
    """A value from the expected.json convention: {"_type": name, "value": text}."""
    if isinstance(spec, dict):
        if spec.get("_type") == "timedelta":
            return TimeDelta(*(int(part) for part in spec["value"].split(",")))
        return {k: build(v) for k, v in spec.items()}
    if isinstance(spec, list):
        return [build(item) for item in spec]
    return spec


@pytest.fixture(params=["orjson", "stdlib"])
def engine(request, monkeypatch):
    if request.param == "orjson" and not encode_module.HAS_ORJSON:
        pytest.skip("orjson is not installed")
    monkeypatch.setattr(encode_module, "USE_ORJSON", request.param == "orjson")


@pytest.mark.parametrize("case", VALID, ids=lambda case: case["name"])
def test_scalar_wire_and_components(case):
    value = case_value(case)
    suffixed = case["payload"] + "::TD"
    wires = {
        None: suffixed,
        "json": f'"{suffixed}"',
        "xml": XML_ROOT.format(suffixed),
        "msgpack": bytes.fromhex(case["msgpack"]),
    }
    for transport, wire in wires.items():
        assert to_tytx(value, transport) == wire
        decoded = from_tytx(wire, transport)
        assert type(decoded) is TimeDelta
        assert (decoded.months, decoded.days, decoded.microseconds) == (
            int(case["months"]),
            int(case["days"]),
            int(case["microseconds"]),
        )
        assert to_tytx(decoded, transport) == wire


@pytest.mark.parametrize("case", FIXTURES["invalid"], ids=lambda case: repr(case["payload"][:30]))
def test_invalid_payload_is_an_error(case):
    payload = case["payload"]
    for data, transport in (
        (payload + "::TD", None),
        (json.dumps({"a": payload + "::TD"}) + "::JS", None),
        (b"\xc8" + (len(payload.encode()) + 3).to_bytes(2, "big") + b"\x04TD:" + payload.encode(), "msgpack"),
    ):
        with pytest.raises(ValueError) as error:
            from_tytx(data, transport)
        assert str(error.value) == case["error"]


@pytest.mark.parametrize("case", FIXTURES["documents"], ids=lambda case: case["name"])
def test_documents(case, engine):
    value = build(case["value"])
    for transport, wire in (
        (None, case["json"]),
        ("xml", case["xml"]),
        ("msgpack", bytes.fromhex(case["msgpack"])),
    ):
        assert to_tytx(value, transport) == wire
        assert from_tytx(wire, transport) == value


@pytest.mark.parametrize("case", FIXTURES["documents"], ids=lambda case: case["name"])
def test_records(case):
    value = build(case["value"])
    record = json.loads(case["line"])
    assert list(to_tytx_iter([value])) == [record]
    assert list(from_tytx_iter([record])) == [value]


def test_xml_element():
    case = FIXTURES["xml_element"]
    value = build(case["value"])
    assert to_tytx(value, "xml") == case["xml"]
    assert from_tytx(case["xml"], "xml") == value


def test_query_string():
    case = FIXTURES["query_string"]
    value = build(case["value"])
    assert to_tytx(value, qs=True) == case["qs"]
    assert from_tytx(case["qs"]) == value


def test_distinct_values():
    assert TimeDelta(0, 1, 0) != TimeDelta(0, 0, 86_400_000_000)
    assert TimeDelta(1, 0, 0) != TimeDelta(0, 30, 0)
    assert TimeDelta() is not None and TimeDelta() == TimeDelta(0, 0, 0)
    assert TimeDelta(0, 1, 0) != timedelta(days=1)
    assert len({TimeDelta(1), TimeDelta(1, 0, 0), TimeDelta(0, 1)}) == 2


def test_literal_strings():
    # ::T protects a literal string. XML adds it, the JSON encoder does not.
    assert from_tytx('{"a":"1,0,0::TD::T"}::JS') == {"a": "1,0,0::TD"}
    assert from_tytx(to_tytx("1,0,0::TD", "xml"), "xml") == "1,0,0::TD"
    assert from_tytx(to_tytx({"a": "1,0,0::TD"}, "msgpack"), "msgpack") == {"a": "1,0,0::TD"}
    assert from_tytx(to_tytx({"a": "1,0,0::TD"})) == {"a": TimeDelta(1)}


def test_reader_without_td(monkeypatch):
    # An older reader has no TD entry: the value arrives as its text.
    documents = {t: to_tytx({"a": TimeDelta(1, -2, 3)}, t) for t in (None, "msgpack")}
    monkeypatch.delitem(SUFFIX_TO_TYPE, "TD")
    for transport, wire in documents.items():
        assert from_tytx(wire, transport) == {"a": "1,-2,3::TD"}


def test_td_is_reserved():
    class Other:
        pass

    with pytest.raises(ValueError, match="'TD' is already registered for TimeDelta"):
        register_type(Other, "TD", str, lambda s: Other())
    assert SUFFIX_TO_TYPE["TD"][0] is TimeDelta


def test_registered_subclass_keeps_its_suffix():
    class Pause(TimeDelta):
        __tytx_suffix__ = "PAUSE"

        def to_tytx(self):
            return str(self)

        @classmethod
        def from_tytx(cls, s):
            return cls(*(int(part) for part in s.split(",")))

    register_class(Pause)
    try:
        for transport in (None, "msgpack"):
            decoded = from_tytx(to_tytx([Pause(1), TimeDelta(1)], transport), transport)
            assert [type(item) for item in decoded] == [Pause, TimeDelta]
    finally:
        del TYPE_REGISTRY[Pause], SUFFIX_TO_TYPE["PAUSE"]
        CUSTOM_TYPES.discard(Pause)


@pytest.mark.parametrize("bad", [1.0, True, "1", None, date(2025, 1, 1)])
def test_component_must_be_an_integer(bad):
    with pytest.raises(TypeError, match="TimeDelta days must be an integer"):
        TimeDelta(0, bad, 0)


@pytest.mark.parametrize("bad", [2**63, -(2**63) - 1])
def test_component_range(bad):
    with pytest.raises(ValueError, match="TimeDelta microseconds is out of the signed 64-bit range"):
        TimeDelta(0, 0, bad)


def test_immutable_and_copyable():
    value = TimeDelta(1, -1, 1)
    with pytest.raises(AttributeError):
        value.months = 2
    with pytest.raises(AttributeError):
        del value.months
    assert copy.deepcopy(value) == value
    assert pickle.loads(pickle.dumps(value)) == value
    assert repr(value) == "TimeDelta(months=1, days=-1, microseconds=1)"


def test_untyped_paths_refuse_it(engine):
    # Never written as a plain object without the suffix.
    for transport in (None, "msgpack"):
        with pytest.raises(TypeError):
            to_tytx({"a": TimeDelta(1)}, transport, raw=True)


def test_datetime_timedelta_is_not_encoded(engine):
    for transport in (None, "msgpack"):
        with pytest.raises(TypeError):
            to_tytx({"a": timedelta(days=1)}, transport)
