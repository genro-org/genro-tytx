# Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
"""
TimeDelta: the value of the TD suffix (Time Delta / Interval).

A TimeDelta has three independent signed integer components: months, days and
microseconds. No component is converted into another one: one month is not
30 days, and one day is not 24 hours.
"""

from __future__ import annotations

import re

COMPONENT_MIN = -(2**63)
COMPONENT_MAX = 2**63 - 1

# The canonical text of one component. No "+", no "-0", no leading zero, no
# space. A signed 64-bit integer has 19 digits at most.
COMPONENT_PATTERN = re.compile(r"0|-?[1-9][0-9]{0,18}")


def _check_component(name: str, value: int) -> int:
    """Return value if it is an int in the signed 64-bit range."""
    if type(value) is not int:
        raise TypeError(f"TimeDelta {name} must be an integer")
    if not COMPONENT_MIN <= value <= COMPONENT_MAX:
        raise ValueError(f"TimeDelta {name} is out of the signed 64-bit range: {value}")
    return value


class TimeDelta:
    """An immutable interval of months, days and microseconds.

    Two values are equal when all three components are equal. There is no
    order: one month and 30 days cannot be compared without a calendar.

    This is not a dataclass or a tuple: orjson and msgpack write those types
    natively, without the TD suffix.

    Raises:
        TypeError: if a component is not an int (bool is refused)
        ValueError: if a component is out of the signed 64-bit range
    """

    __slots__ = ("months", "days", "microseconds")

    months: int
    days: int
    microseconds: int

    def __init__(self, months: int = 0, days: int = 0, microseconds: int = 0):
        object.__setattr__(self, "months", _check_component("months", months))
        object.__setattr__(self, "days", _check_component("days", days))
        object.__setattr__(self, "microseconds", _check_component("microseconds", microseconds))

    def __setattr__(self, name: str, value: object) -> None:
        raise AttributeError(f"TimeDelta is immutable: cannot set {name}")

    def __delattr__(self, name: str) -> None:
        raise AttributeError(f"TimeDelta is immutable: cannot delete {name}")

    def __reduce__(self) -> tuple[type, tuple[int, int, int]]:
        return (TimeDelta, (self.months, self.days, self.microseconds))

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, TimeDelta):
            return NotImplemented
        return (self.months, self.days, self.microseconds) == (
            other.months,
            other.days,
            other.microseconds,
        )

    def __hash__(self) -> int:
        return hash((self.months, self.days, self.microseconds))

    def __str__(self) -> str:
        """The TD payload: "months,days,microseconds"."""
        return f"{self.months},{self.days},{self.microseconds}"

    def __repr__(self) -> str:
        return (
            f"TimeDelta(months={self.months}, days={self.days}, microseconds={self.microseconds})"
        )


def parse_timedelta(s: str) -> TimeDelta:
    """Read a TD payload. Only the canonical text is accepted.

    Raises:
        ValueError: if the text is not canonical, or a component is out of
            the signed 64-bit range
    """
    parts = s.split(",")
    if len(parts) != 3 or not all(COMPONENT_PATTERN.fullmatch(part) for part in parts):
        raise ValueError(f"TD payload is not canonical 'months,days,microseconds': '{s}'")
    months, days, microseconds = parts
    return TimeDelta(int(months), int(days), int(microseconds))
