"""Check the plugin's web server against recorded answers.

Starts the plugin's desktop test server (stub XPLM) on the sample navigation database in fixture/xplane, asks it the
navigation, map and page questions listed in expected.json, then drives flight plan edits and checks each resulting
route. expected.json was recorded from the original Python bridge, which the plugin replaced.

    python plugin/tests/check_plugin.py <path to gtn750_test_server>
"""
import json
import os
import shutil
import subprocess
import sys
import socket
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = "http://127.0.0.1:8751"


def fetch(path, body=None):
    req = urllib.request.Request(BASE + path, data=body, method="POST" if body else "GET", headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read(), r.reason
    except urllib.error.HTTPError as e:
        return e.code, "", b"", e.reason


def same(a, b, where, out):
    if isinstance(a, float) or isinstance(b, float):
        if not (isinstance(a, (int, float)) and isinstance(b, (int, float))) or abs(a - b) > 1e-6 * max(1, abs(a)):
            out.append(f"{where}: {a!r} != {b!r}")
        return
    if type(a) is not type(b):
        out.append(f"{where}: {type(a).__name__} != {type(b).__name__}")
    elif isinstance(a, dict):
        if set(a) != set(b):
            out.append(f"{where}: keys differ {sorted(set(a) ^ set(b))}")
        for k in a.keys() & b.keys():
            same(a[k], b[k], f"{where}.{k}", out)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append(f"{where}: length {len(a)} != {len(b)}")
        for i, (x, y) in enumerate(zip(a, b)):
            same(x, y, f"{where}[{i}]", out)
    elif a != b:
        out.append(f"{where}: {a!r} != {b!r}")


def wait():
    for _ in range(100):
        try:
            urllib.request.urlopen(BASE + "/airports?q=M", timeout=1)
            return
        except OSError:
            time.sleep(0.2)
    raise SystemExit(f"{BASE} did not start")


def check_requests(expected, failures):
    for row in expected:
        status, kind, body, _ = fetch(row["path"])
        diffs = []
        if status != row["status"]:
            diffs.append(f"status {status} != {row['status']}")
        elif "json" in row:
            if "json" not in kind:
                diffs.append(f"content type {kind}")
            else:
                same(row["json"], json.loads(body), "", diffs)
        elif "file" in row:
            want = row.get("prefix", "").encode() + (REPO / row["file"]).read_bytes()
            if body != want:
                diffs.append(f"body differs from {row['file']}")
        if diffs:
            failures.append(f"{row['path']}: " + "; ".join(diffs[:5]))
    print(f"{len(expected)} requests checked")


def check_edits(expected, failures):
    # The stub GPS keeps the plan the plugin loads, so /route shows the result.
    for row in expected:
        revision = json.loads(fetch("/route")[2])["revision"]
        msg = row["edit"]
        status, _, _, reason = fetch("/control", json.dumps(dict(msg, action="route", revision=revision)).encode())
        if status != row["status"]:
            failures.append(f"route {msg['op']}: status {status} ({reason}), expected {row['status']}")
            continue
        if status == 204:
            got = json.loads(fetch("/route")[2])
            diffs = []
            same(row["enroute"], got["enroute"], "enroute", diffs)
            same(row["fields"], got["fields"], "fields", diffs)
            if diffs:
                failures.append(f"route {msg['op']}: " + "; ".join(diffs[:5]))
    status, _, _, reason = fetch("/control", json.dumps({"action": "route", "revision": "old", "op": "remove", "index": 1}).encode())
    if (status, reason) != (409, "Flight plan changed. Reopen Flight Plan"):
        failures.append(f"stale revision: {status} {reason}")
    print(f"{len(expected) + 1} flight plan edits checked")


def raw_status(method, path, headers, body=None):
    req = urllib.request.Request(BASE + path, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def check_elevations(failures):
    # VCALC's "Above WPT" needs the field elevation of the airports in the plan (apt.dat: MPDA 89 ft, MPBO 10 ft).
    route = json.loads(fetch("/route")[2])
    airports = [r["id"] for r in route["enroute"] if r["kind"] == 1]
    expected = {k: v for k, v in {"MPDA": 89, "MPBO": 10}.items() if k in airports}
    if not expected or route.get("elevations") != expected:
        failures.append(f"route elevations: {route.get('elevations')!r} for airports {airports}")


def check_guards(failures):
    # DNS rebinding and cross-site requests are refused; the panel's own requests still work.
    body = json.dumps({"action": "xpdrCode", "value": 1200}).encode()
    cases = [
        ("GET", "/position", {"Host": "evil.example:8751"}, None, 403),
        ("GET", "/position", {"Host": "127.0.0.1:8751"}, None, 200),
        ("POST", "/control", {"Content-Type": "text/plain"}, body, 403),
        ("POST", "/control", {"Content-Type": "application/json", "Origin": "http://evil.example"}, body, 403),
        ("POST", "/control", {"Content-Type": "application/json", "Origin": "http://127.0.0.1:8751"}, body, 204),
        # Only this PC's own name, bare or with a home-network suffix: not a domain that starts with it.
        ("GET", "/position", {"Host": f"{socket.gethostname()}.evil.example:8751"}, None, 403),
        ("GET", "/position", {"Host": f"{socket.gethostname()}.local:8751"}, None, 200),
        # Bodies over the limit and chunked bodies are refused before they are buffered.
        ("POST", "/control", {"Content-Type": "application/json"}, b" " * 5000, 413),
        ("POST", "/control", {"Content-Type": "application/json", "Transfer-Encoding": "chunked"}, b"2\r\n{}\r\n0\r\n\r\n", 411),
    ]
    for method, path, headers, data, want in cases:
        got = raw_status(method, path, headers, data)
        if got != want:
            failures.append(f"guard {method} {path} {headers}: {got} != {want}")
    print(f"{len(cases)} request guards checked")


def check_weather(failures):
    """The weather picture from the stub's invented weather (xplm_stub.cpp): grid, cores and METARs."""
    status, _, body, _ = fetch("/weather")
    if status != 200:
        failures.append(f"/weather: HTTP {status}")
        return
    wx = json.loads(body)
    n = wx["size"]
    want = {"available": True, "size": 41, "spacing": 5.0, "lat": 8.3, "lon": -82.5}
    for k, v in want.items():
        if wx.get(k) != v:
            failures.append(f"/weather {k}: {wx.get(k)!r} != {v!r}")
    for k in ("precip", "snow", "cover", "tops", "convective"):
        if len(wx[k]) != n * n:
            failures.append(f"/weather {k}: {len(wx[k])} samples")
    # Squall line cores north-northeast, nothing far south, the aircraft in light rain.
    at = lambda nm_north, nm_east: wx["precip"][(n // 2 + round(nm_north / 5)) * n + n // 2 + round(nm_east / 5)]
    if max(wx["precip"]) < 80 or at(-60, 0) != 0 or not 5 <= at(5, 5) < 30:
        failures.append(f"/weather precip: max {max(wx['precip'])}, south {at(-60, 0)}, David {at(5, 5)}")
    if not any(wx["convective"]) or max(wx["tops"]) < 400:
        failures.append("/weather: no thunderstorm tops")
    airports = {a["id"]: a for a in wx["airports"]}
    if [a["id"] for a in wx["airports"]] != ["MPDA", "MRGF", "MPBO", "MRPM", "MPCH"]:
        failures.append(f"/weather airports: {list(airports)}")
    expect = {
        "MPDA": ("downloaded", "MVFR", "MPDA 081300Z 24008KT 9999 -RA FEW012 BKN018 26/23 Q1010"),
        "MRGF": ("simulated", "MVFR", "MRGF 081430Z 24014G22KT 5000 TSRA SCT019 BKN022CB FEW310 26/24 Q1010"),
        "MPBO": ("simulated", "VFR", "MPBO 081430Z 24008KT 9999 SCT020 FEW310 26/23 Q1010"),
    }
    for ident, (source, category, metar) in expect.items():
        got = airports.get(ident, {})
        if (got.get("source"), got.get("category"), got.get("metar")) != (source, category, metar):
            failures.append(f"/weather {ident}: {got.get('source')} {got.get('category')} {got.get('metar')!r}")
    print(f"weather: {len(wx['airports'])} METARs, grid {n} x {n}")


def check_airspaces(failures):
    # OpenAir files from "Resources/default data/airspaces" (fixture.txt) and "Custom Data/Airspaces" (written in main).
    def ask(**q):
        query = "&".join(f"{k}={v}" for k, v in dict(dict(lat=8.30, lon=-82.50, ft=3000, agl=2900), **q).items())
        status, _, body, _ = fetch("/airspaces?" + query)
        return json.loads(body)["airspaces"] if status == 200 else status

    def rows(**q):
        got = ask(**q)
        return got if isinstance(got, int) else [(r["name"], r["status"], r["nm"]) for r in got]

    cases = [
        # Parked: inside the TMA; the CTR's ceiling is below the aircraft; the range is south; one more than 100 NM away is left out.
        ({}, [("DAVID TMA (TEST)", "Inside", 0.0), ("DAVID CTR (TEST)", "Above", 1.7), ("MR-TEST CHIRIQUI RANGE", "", 10.8),
              ("BOQUETE SECTOR (TEST)", "", 12.0), ("ZONA \u00c9PSILON", "", 18.8), ("PUNTA BURICA DANGER AREA", "", 23.3),
              ("\u00c1REA LATIN-1", "", 25.1)]),
        # Heading south at 120 kt: the range is 5.4 minutes ahead and moves up with the alerts.
        ({"trk": 180, "gs": 120}, [("DAVID TMA (TEST)", "Inside", 0.0), ("MR-TEST CHIRIQUI RANGE", "Ahead 5 min", 10.8),
                                   ("DAVID CTR (TEST)", "Above", 1.7)]),
        # Low and close to the CTR: within 2 NM; the TMA floor is above.
        ({"lon": -82.40, "ft": 1000, "agl": 900}, [("DAVID CTR (TEST)", "Within 2 NM", 0.9), ("DAVID TMA (TEST)", "Below", 0.0)]),
        # Inside the CTR, heading out of it toward the sector whose floor is 700 ft above the ground.
        ({"lat": 8.39, "lon": -82.435, "ft": 1500, "agl": 1400, "trk": 0, "gs": 100},
         [("DAVID TMA (TEST)", "Inside", 0.0), ("DAVID CTR (TEST)", "Inside", 0.0), ("BOQUETE SECTOR (TEST)", "Ahead 4 min", 6.6)]),
    ]
    for query, want in cases:
        got = rows(**query)
        if got[: len(want)] != want:
            failures.append(f"airspaces {query}: {got}")
    first = ask()[0]
    want = {"name": "DAVID TMA (TEST)", "type": "Class C", "cls": "C", "floor": "1500 MSL", "ceiling": "FL195", "nm": 0.0, "brg": None,
            "status": "Inside", "alert": True, "freq": "120.300", "station": "David Approach"}
    if first != want:
        failures.append(f"airspace row: {first}")
    if ask(lat="x") != 503:
        failures.append("airspaces without a position should fail")
    print(f"{len(cases) + 2} airspace answers checked")


def main(binary):
    expected = json.loads((HERE / "expected.json").read_text())
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        install, plugin = Path(tmp) / "X-Plane 12", Path(tmp) / "plugins" / "GTN750"
        shutil.copytree(HERE / "fixture" / "xplane", install)
        # The user's own airspace files: one UTF-8 with a byte order mark, one Windows-1252.
        custom = install / "Custom Data" / "Airspaces"
        custom.mkdir(parents=True)
        (custom / "utf8.txt").write_bytes("\ufeffAC Q\nAN ZONA \u00c9PSILON\nAL SFC\nAH 3000ft MSL\nV X=08:18:00 N 082:10:00 W\nDC 1\n".encode())
        (custom / "latin1.txt").write_bytes("AC P\r\nAN \u00c1REA LATIN-1\r\nAL SFC\r\nAH FL050\r\nV X=08:36:00 N 082:12:00 W\r\nDC 0.2\r\n".encode("cp1252"))
        (plugin / "lin_x64").mkdir(parents=True)
        (plugin / "web").symlink_to(REPO, target_is_directory=True)
        (plugin / "settings.txt").write_text("port=8751\n")
        env = dict(os.environ, GTN_XPLANE=str(install) + "/", GTN_PLUGIN_PATH=str(plugin / "lin_x64" / "GTN750.xpl"))
        server = subprocess.Popen([binary], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            wait()
            check_requests(expected["requests"], failures)
            check_edits(expected["edits"], failures)
            check_elevations(failures)
            check_guards(failures)
            check_weather(failures)
            check_airspaces(failures)
        finally:
            server.terminate()
            server.wait(timeout=10)
    for f in failures:
        print("FAIL", f)
    print("OK" if not failures else f"{len(failures)} failures")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
