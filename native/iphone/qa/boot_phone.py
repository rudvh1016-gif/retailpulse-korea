"""Select a simulator and bound boot time before running any app assertions."""
import json
import re
import subprocess
import sys


MEDIUM = ("iPhone 17", "iPhone 17 Pro", "iPhone 16 Pro", "iPhone 16",
          "iPhone 15 Pro", "iPhone 15", "iPhone 14 Pro")


def candidates(devices, size):
    phones = []
    for runtime, rows in devices.items():
        if "iOS-" not in runtime:
            continue
        version = tuple(map(int, re.findall(r"\d+", runtime.split("iOS-")[-1])))
        for phone in rows:
            name = phone["name"]
            if size == "medium" and name in MEDIUM:
                rank = -MEDIUM.index(name)
            elif size == "large" and (match := re.fullmatch(r"iPhone (\d+) Pro Max", name)):
                rank = int(match[1])
            else:
                continue
            phones.append((version, rank, name, phone["udid"]))
    return sorted(phones, reverse=True)


def boot(phones, run=subprocess.run):
    for version, _, name, device in (phones * 2)[:2]:
        print(f"Starting {name}, iOS {'.'.join(map(str, version))}", file=sys.stderr)
        try:
            run(["xcrun", "simctl", "bootstatus", device, "-b"], stdout=sys.stderr,
                timeout=300, check=True)
            return device
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as exc:
            print(f"::warning::Simulator boot failed ({type(exc).__name__})", file=sys.stderr)
            try:
                run(["xcrun", "simctl", "shutdown", device], stdout=sys.stderr, timeout=30)
            except subprocess.TimeoutExpired:
                print("Simulator shutdown timed out", file=sys.stderr)
    raise SystemExit("No simulator booted. App checks were not run.")


if __name__ == "__main__":
    devices = json.loads(subprocess.check_output(
        ["xcrun", "simctl", "list", "devices", "available", "-j"], timeout=60))["devices"]
    size = sys.argv[1]
    available = candidates(devices, size)
    if available or size != "medium":
        print(boot(available))
