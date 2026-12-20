"""Run with the v11 SDK installed. The payloads below are controlled examples."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.outputs import check, packet, row, sdk_expected  # noqa: E402


def main():
    ids = [5, 19, 42, 89]
    scores = [1, 0.000001, 0.5, 0.25]
    reference = sdk_expected(ids, scores, max_weight_limit=65535)
    for name, actual, wanted in [
        ("truncated", row([5, 19, 42], [65535, 32768, 16384]), "BLOCK"),
        ("correct", row([89, 42, 5], [16384, 32768, 65535]), "PASS"),
        ("no capture", None, "UNKNOWN"),
    ]:
        case = packet({"network":"local", "netuid":71, "mechid":0}, reference,
                      require=["gateway"], observed={"gateway":actual})
        result = check(case)
        print(name, result["status"], result["code"])
        if result["status"] != wanted:
            raise AssertionError(result)


if __name__ == "__main__":
    main()
