"""Replay just the reviewed, pinned conversions. See docs/floors.md."""
import __future__
import argparse
import ast
import hashlib
import json
import sys
import time
from array import array
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, localcontext
from pathlib import Path
from urllib.request import urlopen

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "provenance"
PROJECTS = {
    "lium": ("Datura-ai/lium-io", "neurons/validators/src/clients/subtensor_client.py"),
    "gm": ("taostat/gm-validator", "validator/src/gm_validator/alpha_economics.py"),
    "sdk": ("RaoFoundation/bittensor", "bittensor/utils/weight_utils.py"),
}
# SHA-256 over the complete UTF-8 file with LF and exactly one final newline.
PINS = {
    "lium": {
        "before": ("ba2e4d595bbbfd98dabc31df3fd6b9afcee4a2aa",
                   "e96ac1ff49c46bf11053cb5e846e722beee87142a522c6361bb1e08aff51dafe"),
        "fixed": ("9d6e15d6ff6e2a5eb0bf3a4497668581a6aabdf1",
                  "2cf7e1ae82d47ef47c305f792b7c83fcd6fa3d5f38e64a3de9e65eb2e9c2926f"),
    },
    "gm": {
        "before": ("3e858d2bd956c065d9ee7eb06ad702761c5c7f33",
                   "be93caad9f0f7f3476ff684657cbcd081efb9e9d301dd813e5ad25411346e0f4"),
        "fixed": ("ca7ec12bbbbd7b72039e7e47fad9e7bb1e7254c1",
                  "177e46f7dfe81d72f7d94242ace73e44d7c37146c49e83a8fa673649d4cc6d09"),
    },
    "sdk": {
        "9.10.1": ("955efa9dc819f5c39cd45685f352bcb693b8e90b",
                   "78af9cccb05abc8775a89853176f804cd2d6287b9885418bdc1dfd25151c1ce6"),
    },
}
MAX_BYTES = 64 * 1024


def checked_source(project, label, data):
    if len(data) > MAX_BYTES:
        raise ValueError("unexpected source size")
    normalized = data.decode("utf-8").replace("\r\n", "\n").rstrip("\n") + "\n"
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    if digest != PINS[project][label][1]:
        raise ValueError(f"{project}/{label}: unexpected source digest {digest}")
    return normalized


def load_source(key, directory):
    project, label = key
    revision, _ = PINS[project][label]
    repo, path = PROJECTS[project]
    if directory is not None:
        data = (directory / f"{project}-{revision}.txt").read_bytes()
    else:
        url = f"https://raw.githubusercontent.com/{repo}/{revision}/{path}"
        for attempt in range(3):
            try:
                with urlopen(url, timeout=20) as response:
                    data = response.read(MAX_BYTES + 1)
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(1 + attempt)
    return key, data


def select(data, lines, label):
    """Use only reviewed statements. Never load a validator module or run imports."""
    project, revision = label.split(":")
    source = checked_source(project, revision, data)
    nodes = [n for n in ast.walk(ast.parse(source))
             if isinstance(n, (ast.Assign, ast.FunctionDef)) and n.lineno in lines]
    if [n.lineno for n in nodes] != lines:
        raise ValueError(f"{label}: selected statements changed")
    return compile(ast.Module(nodes, type_ignores=[]), label, "exec",
                   flags=__future__.annotations.compiler_flag, dont_inherit=True)


def namespace():
    return {"__builtins__": {
        "Decimal": Decimal, "ValueError": ValueError, "enumerate": enumerate,
        "float": float, "hasattr": hasattr, "int": int, "len": len, "list": list,
        "max": max, "min": min, "next": next, "range": range, "round": round,
        "sorted": sorted, "sum": sum, "zip": zip,
    }}


def execute(sources):
    # Lium starts AFTER process_weights_for_netuid. Preserve the source's f32
    # input and the older SDK's tolist() interface without installing NumPy.
    sdk = select(sources["sdk", "9.10.1"], [21, 167], "sdk:9.10.1")
    lium = {
        "before": select(sources["lium", "before"], [392], "lium:before"),
        "fixed": select(sources["lium", "fixed"], [52, 423], "lium:fixed"),
    }
    gm = {
        "before": select(sources["gm", "before"], [22, 25, 117], "gm:before"),
        "fixed": select(sources["gm", "fixed"], [22, 25, 117, 188, 236], "gm:fixed"),
    }
    if array("f").itemsize != 4 or array("q").itemsize != 8:
        raise RuntimeError("This replay needs 32-bit floats and 64-bit integers")
    results = {}
    for label in ("before", "fixed"):
        scope = namespace()
        if label == "before":
            exec(sdk, scope)
        scope["processed_uids"] = array("q", [1, 2, 3])
        scope["processed_weights"] = array("f", [1, 1e-9, 0])
        exec(lium[label], scope)
        results["lium", label] = (scope["uint_uids"], scope["uint_weights"])
        if label == "fixed" and scope["floored_count"] != 1:
            raise ValueError("Lium should floor exactly one miner")
        check_rounding(lium[label], scope, label)

        scope = namespace()
        exec(gm[label], scope)
        with localcontext() as ctx:
            ctx.prec = 28
            pairs = scope["normalize_weights"]([(7, dust())], burn_uid=99)
            results["gm", label] = ([u for u, _ in pairs], [w for _, w in pairs])
            check_overflow(scope["normalize_weights"], label)
    return results


def dust():
    return Decimal("0.000064") / Decimal("2415")


def check_rounding(program, scope, label):
    # Probe opposite sides of half a unit, including an explicit exclusion.
    scope["processed_uids"] = array("q", [10, 11, 12, 13])
    scope["processed_weights"] = array("f", [1, 0.49 / 65535, 0.51 / 65535, 0])
    exec(program, scope)
    expected = {10: 65535, 12: 1}
    if label == "fixed":
        expected[11] = 1
    actual = list(zip(scope["uint_uids"], scope["uint_weights"], strict=True))
    if actual != sorted(expected.items()):
        raise ValueError(f"Lium {label}: unexpected half-unit result")


def check_overflow(normalize, label):
    # Original stress extension, outside the upstream single-miner example.
    # Two large shares plus many tiny positives oversubscribe the u16 budget.
    scores = [(1, Decimal("0.51")), (2, Decimal("0.49"))]
    scores.extend((i, dust()) for i in range(3, 103))
    pairs = normalize(scores, burn_uid=255)
    values = dict(pairs)
    if len(values) != len(pairs) or sum(values.values()) != 65535 or values[1] < values[2]:
        raise ValueError(f"GM {label}: wrong total or inverted rank")
    covered = sum(values.get(i, 0) >= 1 for i in range(3, 103))
    if covered != (100 if label == "fixed" else 0):
        raise ValueError(f"GM {label}: unexpected overflow result")
    if normalize([(7, Decimal(0))], burn_uid=99) != [(99, 65535)]:
        raise ValueError(f"GM {label}: zero score received weight")


def vector(pair):
    return {"uids": pair[0], "weights": pair[1]}


def records(outputs):
    """Independent arithmetic expectations for the two upstream test inputs."""
    reports = {}
    for project in ("lium", "gm"):
        repo, path = PROJECTS[project]
        report = {
            "project": "Lium" if project == "lium" else "GM Validator",
            "netuid": 51 if project == "lium" else None,
            "source": f"https://github.com/{repo}/commit/{PINS[project]['fixed'][0]}",
            "evidence": "Pinned upstream conversion on a constructed regression input",
            "path": path,
        }
        if project == "lium":
            inputs = [[1, 1], [2, 1e-9], [3, 0]]
            expected = ([1, 2], [65535, 1])
            sdk_rev, digest = PINS["sdk"]["9.10.1"]
            report.update({"policy": "positive floor after SDK processing, maximum 65535",
                           "legacySdk": {"version": "9.10.1", "revision": sdk_rev,
                                         "sha256": digest}})
        else:
            inputs = [[7, float(dust())]]
            expected = ([7, 99], [1, 65534])
            report.update({"policy": "positive floor funded from the burn remainder",
                           "testnet": True, "burnUid": 99, "share": "0.000064/2415"})
        report["runs"] = []
        for label, (revision, digest) in PINS[project].items():
            report["runs"].append({"id": label, "revision": revision, "sha256": digest,
                                   "input": inputs, "expected": vector(expected),
                                   "actual": vector(outputs[project, label])})
        reports[project] = report
    return reports


def verify(fetch=False, directory=None):
    if fetch or directory is not None:
        keys = [(p, label) for p, pins in PINS.items() for label in pins]
        with ThreadPoolExecutor(max_workers=3) as executor:
            sources = dict(executor.map(lambda key: load_source(key, directory), keys))
        return records(execute(sources))
    # Offline checks use explicit goldens, never a fallback from failed acquisition.
    return records({
        ("lium", "before"): ([1], [65535]),
        ("lium", "fixed"): ([1, 2], [65535, 1]),
        ("gm", "before"): ([99], [65535]),
        ("gm", "fixed"): ([7, 99], [1, 65534]),
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--fetch", action="store_true", help="read and execute five pinned sources")
    mode.add_argument("--source-dir", type=Path, help="use local pinned sources instead")
    parser.add_argument("--emit", choices=["lium", "gm"], help="print a fresh record without writing")
    args = parser.parse_args()
    fresh = args.fetch or args.source_dir is not None
    if args.emit and not fresh:
        parser.error("--emit requires --fetch or --source-dir")
    reports = verify(args.fetch, args.source_dir)
    if args.emit:
        print(json.dumps(reports[args.emit], indent=2))
        return
    for project, report in reports.items():
        saved = json.loads((FIXTURES / f"{project}.json").read_text("utf-8"))
        if json.dumps(saved, sort_keys=True) != json.dumps(report, sort_keys=True):
            raise ValueError(f"{project} evidence differs from checked-in result")
        print(f"{project}: before and fixed match ({'upstream source' if fresh else 'offline golden'})")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        sys.exit(f"Weightshift: {exc}")
