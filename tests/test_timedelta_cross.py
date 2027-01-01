# Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
"""TD round trips through the Python, JavaScript and Rust processes.

Each language decodes the documents of the previous one and encodes them
again. The Rust program is examples/td_echo.rs of genro-tytx-rs. Set
TYTX_RS_ECHO to its path to include it.
"""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from genro_tytx import TimeDelta, from_tytx, to_tytx

ROOT = Path(__file__).parent.parent
CROSS = ROOT / "test-cross-language"
FIXTURES = json.loads((CROSS / "td_fixtures.json").read_text("utf-8"))
VALUES = [
    {
        case["name"]: TimeDelta(int(case["months"]), int(case["days"]), int(case["microseconds"])),
        "nested": [None, {"again": TimeDelta(int(case["months"]))}],
    }
    for case in FIXTURES["valid"]
]


def commands():
    result = {"python": [sys.executable, str(CROSS / "td_echo.py")]}
    if shutil.which("node") and (ROOT / "js" / "node_modules").is_dir():
        result["js"] = ["node", str(CROSS / "td_echo.js")]
    if os.environ.get("TYTX_RS_ECHO"):
        result["rust"] = [os.environ["TYTX_RS_ECHO"]]
    return result


def run_echo(command, requests):
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
    text = "".join(json.dumps(request) + "\n" for request in requests)
    done = subprocess.run(command, input=text, capture_output=True, text=True, env=env, check=True)
    return [json.loads(line) for line in done.stdout.splitlines()]


@pytest.mark.parametrize("chain", ["js", "rust", "js rust", "rust js", "js python rust python js"])
def test_chain(chain):
    available = commands()
    languages = chain.split()
    missing = sorted(set(languages) - set(available))
    if missing:
        pytest.skip(f"not available: {', '.join(missing)}")
    documents = [(value, t) for value in VALUES for t in ("json", "xml", "msgpack")]
    sent = []
    for value, transport in documents:
        wire = to_tytx(value, transport)
        sent.append({"transport": transport, "wire": wire.hex() if transport == "msgpack" else wire})
    received = sent
    for language in languages:
        received = run_echo(available[language], received)
        assert received == sent, language
    for (value, transport), reply in zip(documents, received, strict=True):
        wire = bytes.fromhex(reply["wire"]) if transport == "msgpack" else reply["wire"]
        assert from_tytx(wire, transport) == value
