"""Capture u16 outputs locally. No SDK client, endpoint, or wallet is created."""
import json
import subprocess
from decimal import Decimal
from math import isfinite
from numbers import Real
from operator import index
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def integers(seq):
    def integer(x):
        if isinstance(x, bool):
            raise TypeError("expected an integer, not bool")
        n = index(x)
        if not 0 <= n <= 65535:
            raise ValueError("outside u16")
        return n
    return [integer(x) for x in seq]


def row(uids, values):
    """Keep array boundaries. zip() here could hide the bug under test."""
    return {"uids": integers(uids), "weights": integers(values)}


def sdk_expected(uids, scores, *, max_weight_limit):
    """Independent v11 reference after subnet-specific policy, before storage."""
    cap = integers([max_weight_limit])[0]
    ids = integers(uids)
    if isinstance(scores, (str, bytes, bytearray)):
        raise TypeError("expected a sequence of numeric scores")
    values = []
    for score in scores:
        if isinstance(score, bool) or not isinstance(score, (Real, Decimal)):
            raise TypeError("expected a real numeric score")
        values.append(float(score))
    if (not cap or not ids or len(ids) != len(values) or len(set(ids)) != len(ids)
            or not all(isfinite(n) and n >= 0 for n in values) or not max(values)):
        raise ValueError("need unique targets, matching positive mass and a valid cap")
    from bittensor.intents.weights import clip_to_max_weight, normalize
    if cap < 65535:
        values = clip_to_max_weight(values, cap / 65535)
    return row(*normalize(ids, values))


def packet(context, expected, *, require, observed, protect=()):
    return {"version": 2, "context": dict(context), "policy": {
        "require": list(require), "protect": integers(protect)},
        "expected": expected, "observed": observed}


def _document(data):
    # Identical bytes on disk and in the bridge, excluding transport newlines.
    return json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(",", ":"))


def write(data, path):
    text = _document(data)
    with Path(path).open("x", encoding="utf8") as handle:
        handle.write(text)


def check(data, *, lock=None, observation=None):
    """Check packet, optional lock and optional observation as independent documents."""
    js = r"""
import {verify,parseDocument} from './src/verify.mjs'
import {bindObservation} from './src/bind.mjs'
import {errorResult} from './src/error.mjs'
import {readFileSync} from 'node:fs'
try{
 const lines=readFileSync(0,'utf8').split(/\r?\n/)
 if(lines.length!==4||lines[3]!=='')throw Error('INVALID_INPUT')
 const data=parseDocument(lines[0]),observation=parseDocument(lines[2])
 // Match CLI validation order and keep the bound packet's observation metadata.
 const packet=observation===null?data:bindObservation(data,observation)
 const lock=parseDocument(lines[1])
 console.log(JSON.stringify(verify(packet,lock===null?undefined:lock)))
}catch(error){console.log(JSON.stringify(errorResult(error)))}
"""
    lines = "".join(_document(doc) + "\n" for doc in (data, lock, observation))
    proc = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT,
                          input=lines, encoding="utf8", timeout=25, check=True, capture_output=True)
    return json.loads(proc.stdout)
