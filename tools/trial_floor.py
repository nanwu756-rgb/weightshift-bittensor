"""Compare two pinned projects' selected checks to the local gate. See docs/trial-floor.md."""
import argparse
import ast
import hashlib
import json
import sys
import time
from array import array
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

if __package__:
    from . import outputs, upstream_floor as floor
else:
    import outputs
    import upstream_floor as floor


# Additional source files, under exactly the same project revisions as upstream_floor.
TEST_PATH = {
    "lium-tests": "neurons/validators/tests/test_incentive_flow.py",
    "gm-tests": "validator/tests/test_alpha_economics.py",
    "gm-submit": "validator/src/gm_validator/bittensor_real.py",
}
EXTRA = {
    ("lium-tests", "before"): "1e770567f32598646d60a6f87d979d7e75bacc34303785b86bf0d68323f615fc",
    ("lium-tests", "fixed"): "14660549fede1418c33bf2b1edf290290be821c60898016cdfa49024b676c446",
    ("gm-tests", "before"): "d804b00cfb140ba0243a7771e793aa1db72086f286b52303bb2a5b7aa8d0b160",
    ("gm-tests", "fixed"): "6072c72d8e51ba1830c23174b407da098f79a7ed52076e696c61400b2be455a8",
    ("gm-submit", "before"): "75b1792c16ab92c5698a93caad7b59ff715adc31f1b33049126c805f9e944032",
}
# Only expressions, never an if body, imports, decorators, client setup or submission.
PROBES = {
    ("lium-tests", "before"): (ast.Return, [44]),
    ("sdk", "9.10.1"): (ast.If, [184, 186, 188, 192]),
    ("gm-submit", "before"): (ast.If, [173, 177]),
    ("gm-tests", "before"): (ast.Assert, [208]),
    ("lium-tests", "fixed"): (ast.Assert, [1213, 1214]),
    ("gm-tests", "fixed"): (ast.Assert, [175, 176, 177]),
}


def load(key, directory):
    if key not in EXTRA:
        return floor.load_source(key, directory)
    name, label = key
    project = name.split("-")[0]
    rev = floor.PINS[project][label][0]
    if directory is not None:
        with (directory / f"{name}-{rev}.txt").open("rb") as fh:
            return key, fh.read(floor.MAX_BYTES + 1)
    repo = floor.PROJECTS[project][0]
    url = f"https://raw.githubusercontent.com/{repo}/{rev}/{TEST_PATH[name]}"
    for attempt in range(3):
        try:
            with urlopen(url, timeout=20) as stream:
                return key, stream.read(floor.MAX_BYTES + 1)
        except OSError:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def expressions(key, raw):
    if key not in EXTRA:
        source = floor.checked_source(*key, raw)
    else:
        if len(raw) > floor.MAX_BYTES:
            raise ValueError(f"{key}: unexpected source size")
        source = raw.decode("utf-8").replace("\r\n", "\n").rstrip("\n") + "\n"
        if hashlib.sha256(source.encode("utf-8")).hexdigest() != EXTRA[key]:
            raise ValueError(f"{key}: unexpected source digest")
    kind, lines = PROBES[key]
    nodes = {n.lineno: n for n in ast.walk(ast.parse(source))
             if isinstance(n, kind) and n.lineno in lines}
    if sorted(nodes) != lines:
        raise ValueError(f"{key}: selected expressions changed")
    result = {}
    for line in lines:
        node = nodes[line]
        expr = node.value if kind is ast.Return else node.test
        if any(isinstance(n, ast.Attribute) or (isinstance(n, ast.Call) and
               (not isinstance(n.func, ast.Name) or n.func.id not in
                {"sum", "min", "len", "float", "int", "zip"})) for n in ast.walk(expr)):
            raise ValueError(f"{key}: unexpected operation")
        result[line] = compile(ast.Expression(expr), f"{key[0]}:{key[1]}", "eval")
    return result


def replay(programs, project, inputs, actual):
    """Apply historical guards, then the fix's row assertions to the very same output."""
    scope = floor.namespace()
    uids, weights = actual["uids"], actual["weights"]
    if project == "lium":
        # Parent SDK checks the float input. The old test helper projects the
        # intercepted floats, so it can see UID 2 even when the u16 output drops it.
        scope.update(uids=array("q", [u for u, _ in inputs]).tolist(),
                     weights=array("f", [w for _, w in inputs]).tolist())
        scope["captured"] = {"uids": scope["uids"], "weights": scope["weights"]}
        projection = eval(programs["lium-tests", "before"][44], scope)
        if not projection[2] > 0:
            raise ValueError("the captured score for UID 2 must be positive")
        guards = programs["sdk", "9.10.1"]
        scope.update(out_uids=uids, out_vals=weights)
    else:
        scope.update(uids=uids, weights=weights)
        guards = programs["gm-submit", "before"]
    if any(eval(condition, scope) for condition in guards.values()):
        raise ValueError(f"{project}: a parent guard triggered")
    if project == "gm":
        pairs = list(zip(uids, weights, strict=True))
        scope.update(u16=pairs, out=pairs, MAX_WEIGHT=65535, weights_by_uid=dict(pairs))
        if not eval(programs["gm-tests", "before"][208], scope):
            raise ValueError("GM parent sum property does not hold")
    for line, condition in programs[project + "-tests", "fixed"].items():
        try:
            if not eval(condition, scope):
                return {"status": "FAIL", "line": line, "error": "AssertionError"}
        except KeyError as exc:
            return {"status": "FAIL", "line": line, "error": "KeyError", "uid": exc.args[0]}
    return {"status": "PASS"}


def known_result(project, sample):
    """Recorded outcomes for the chosen expressions. Never used to construct a row."""
    if project == "lium" and sample in ("before", "pairs-reversed"):
        return {"status": "FAIL", "line": 1213, "error": "AssertionError"}
    if project == "gm" and sample == "before":
        return {"status": "FAIL", "line": 175, "error": "KeyError", "uid": 7}
    return {"status": "PASS"}


def gate(project, run, actual):
    root = floor.FIXTURES.parent / "gate"
    lock = json.loads((root / f"{project}-lock.json").read_text("utf-8"))
    stage, uid, netuid = ("sdk", 2, 51) if project == "lium" else ("budget", 7, None)
    data = outputs.packet({"network": "replay", "netuid": netuid, "mechid": 0},
                          run["expected"], require=[stage], protect=[uid], observed={stage: actual})
    if {k: data[k] for k in ("expected", "policy", "context")} != lock:
        raise ValueError(f"{project}: reviewed lock differs from reference")
    report = outputs.check(data, lock=lock)
    expected_status = "BLOCK" if run["id"] == "before" else "PASS"
    if report["status"] != expected_status:
        raise ValueError(f"{project}: unexpected gate status {report['status']}")
    result = report["stages"][0]
    return {"status": report["status"], "code": report["code"],
            "stage": result["key"], "diffs": result["diffs"]}


def verify(fetch=False, directory=None):
    fresh = fetch or directory is not None
    if fresh:
        keys = [(p, label) for p, pins in floor.PINS.items() for label in pins]
        with ThreadPoolExecutor(max_workers=3) as pool:
            sources = dict(pool.map(lambda key: load(key, directory), keys + list(EXTRA)))
        programs = {key: expressions(key, sources[key]) for key in PROBES}
        records = floor.records(floor.execute(sources))
    else:
        records = floor.verify()
    report = {"mode": "pinned-source" if fresh else "recorded-checks",
              "rows": [], "controls": []}
    for project, record in records.items():
        saved = json.loads((floor.FIXTURES / f"{project}.json").read_text("utf-8"))
        if saved != record:
            raise ValueError(f"{project}: changed upstream result")
        for run in record["runs"]:
            samples = [(run["id"], run["actual"])]
            if run["id"] == "fixed":
                samples.append(("pairs-reversed", {k: v[::-1] for k, v in run["actual"].items()}))
            for sample, actual in samples:
                regression = known_result(project, sample)
                if fresh:
                    measured = replay(programs, project, run["input"], actual)
                    if measured != regression:
                        raise ValueError(f"{project} {sample}: changed assertion outcome {measured}")
                    regression = measured
                row = {"project": project, "revision": run["revision"], "sample": sample,
                       "preflight": {"status": "CLEAR",
                                     "checks": (["sdk:184,186,188,192", "float-projection:44"]
                                                if project == "lium" else
                                                ["submit:173,177", "sum:208"])},
                       "regression": regression, "gate": gate(project, run, actual)}
                report["controls" if sample == "pairs-reversed" else "rows"].append(row)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--fetch", action="store_true", help="verify ten pinned upstream files")
    mode.add_argument("--source-dir", type=Path, help="verify the same files from a local cache")
    parser.add_argument("--json", action="store_true", help="include revisions and complete gate diffs")
    args = parser.parse_args()
    report = verify(args.fetch, args.source_dir)
    if args.json:
        print(json.dumps(report, indent=2))
        return
    print(f"Upstream: {report['mode']} | Gate: local execution | controls are synthetic")
    print("Project  Sample          Old checks  Fix assertions           Gate / changed UIDs")
    for item in report["rows"] + report["controls"]:
        check, result = item["regression"], item["gate"]
        finding = check["status"]
        if "error" in check:
            finding = f"{check['error']} L{check['line']}"
            if "uid" in check:
                finding += f" UID {check['uid']}"
        changed = ",".join(str(d["uid"]) for d in result["diffs"])
        print(f"{item['project']:<8} {item['sample']:<15} {item['preflight']['status']:<11} "
              f"{finding:<24} {result['status']} {result['stage']} {changed}".rstrip())


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        sys.exit(f"Weightshift: {exc}")
