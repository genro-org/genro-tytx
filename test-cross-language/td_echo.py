# Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
"""Decode and encode again each document read from stdin.

One JSON object per line: {"transport": "json"|"xml"|"msgpack", "wire": text}.
A MessagePack wire is hexadecimal. The output has the same form.
td_echo.js and genro-tytx-rs examples/td_echo.rs are the same program.
"""

import json
import sys

from genro_tytx import from_tytx, to_tytx


def echo(request):
    transport, wire = request["transport"], request["wire"]
    if transport == "msgpack":
        result = to_tytx(from_tytx(bytes.fromhex(wire), transport), transport).hex()
    else:
        result = to_tytx(from_tytx(wire, transport), transport)
    return {"transport": transport, "wire": result}


if __name__ == "__main__":
    for line in sys.stdin:
        print(json.dumps(echo(json.loads(line))))
