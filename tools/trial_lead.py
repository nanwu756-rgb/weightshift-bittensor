"""Record historical gateway decisions on matched inputs, without timing humans."""
import argparse
import json
from types import SimpleNamespace
from unittest.mock import patch

if __package__:
    from . import upstream_lead as src, outputs, holdout
else:
    import upstream_lead as src, outputs, holdout


def samples():
    yield "dense", [(0, 0.125), (5, 1), (19, 0.25), (42, 0.5)]
    yield "zero-inside", [(0, 1), (5, 0), (19, 0.25), (42, 0.5)]
    yield "tiny-inside", [(0, 1), (5, 1e-6), (19, 0.25), (42, 0.5)]
    yield "tiny-last", [(0, 1), (5, 0.25), (19, 0.5), (42, 1e-6)]
    yield "both", src.INPUT
    yield "227", [(i, 1e-6 if i == 19 else 1) for i in range(227)]


def compare():
    src.verify_embedded()
    flat, items = [], []
    for name, inputs in samples():
        log = []
        logger = SimpleNamespace(info=log.append, warning=log.append, error=log.append)
        with patch.object(src.bt, "logging", logger):
            runs = src.replay(inputs)
        # Rejected drafts are inspected at the original guard. They were never sent.
        for run in runs:
            ref, candidate = run["expected"], run["actual"]
            p = outputs.packet({"network":"replay","netuid":71,"mechid":0}, ref,
                               require=["gateway"], observed={"gateway":candidate})
            items.append((name, p))
            # All recipe UIDs are sorted and unique here. Only compare unpaired arrays
            # by length. Never infer missing UID ownership from their positions.
            truth = ("LENGTH" if len(candidate["uids"]) != len(candidate["weights"])
                     else ("MATCH" if candidate == ref else "MISMATCH"))
            flat.append(dict(case=name, revision=run["id"], sha=run["revision"],
                             upstream="STOP" if run["rejected"] else "CONTINUE",
                             expected=truth, nIds=len(candidate["uids"]),
                             nWeights=len(candidate["weights"])))
        if any(r["rejected"] for r in runs) and not any("mismatch" in m for m in log):
            raise ValueError("Missing expected historical log")
    results = holdout.batch(items)
    for row, report in zip(flat, results, strict=True):
        if report["code"] != row["expected"]:
            raise ValueError("Gate disagrees with known sequence on " + row["case"])
        stage = report["stages"][0]
        row.update(code=report["code"], verdict=report["status"],
                   differentUids=len(stage["diffs"]) if row["expected"] != "LENGTH" else None,
                   moves=stage.get("assignment", {}).get("moves", []))
    return flat


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-sources", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    if args.check_sources:
        src.check_sources()
    rows = compare()
    if args.json:
        print(json.dumps(rows, indent=2))
    else:
        print("Case         Revision   Original    UID/value   Current comparison")
        for r in rows:
            print("{case:12} {revision:10} {upstream:10} {nIds:4}/{nWeights:<4}   {code}".format(**r))
        print("CONTINUE means Step 1 returned a draft. No transaction or human trial.")
