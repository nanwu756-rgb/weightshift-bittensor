"""Additional wall time to produce a local CLI report, never human diagnosis time."""
import json
from math import ceil
from pathlib import Path
from statistics import median
from subprocess import run
from time import perf_counter_ns

ROOT=Path(__file__).resolve().parents[1]
RECIPES=[
    ("leadpoet","before","MISMATCH"), ("leadpoet","partial","LENGTH"),
    ("leadpoet","fixed","MATCH"), ("lium","before","FLOOR"),
    ("lium","fixed","MATCH"), ("gm","before","FLOOR"), ("gm","fixed","MATCH")
]


def observe(project, revision, expected):
    f="fixtures/gate/"+project
    cmd=["node","gate.mjs",f+"-"+revision+".json","--lock",f+"-lock.json","--format","json"]
    start=perf_counter_ns()
    p=run(cmd,cwd=ROOT,capture_output=True,timeout=15)
    elapsed=(perf_counter_ns()-start)/1e6
    result=json.loads(p.stdout)
    if p.returncode!=int(expected!="MATCH") or result["code"]!=expected:
        raise ValueError(f"unexpected result on {project} {revision}")
    return round(elapsed,3)


def benchmark():
    for recipe in RECIPES:
        observe(*recipe)
    readings={a+"-"+b:[] for a,b,_ in RECIPES}
    for i in range(21):
        offset=i%len(RECIPES)
        for project,revision,expected in RECIPES[offset:]+RECIPES[:offset]:
            readings[project+"-"+revision].append(observe(project,revision,expected))
    times=sorted(t for sample in readings.values() for t in sample)
    return {"unit":"ms","scope":"local CLI wall time only","n":len(times),
            "median":median(times),"p95":times[ceil(.95*len(times))-1],
            "perCaseMedian":{k:median(v) for k,v in readings.items()},"raw":readings}


if __name__=="__main__":
    print(json.dumps(benchmark(),indent=2))
