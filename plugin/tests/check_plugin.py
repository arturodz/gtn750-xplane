"""Check the plugin's web server against recorded answers.

Starts the plugin's desktop test server (stub XPLM) on the sample navigation database in fixture/xplane, asks it the
navigation, map and page questions listed in expected.json, then drives flight plan edits and checks each resulting
route. expected.json was recorded from the original Python bridge, which the plugin replaced.

    python plugin/tests/check_plugin.py <path to gtn750_test_server>
"""
import json
import math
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
              ("\u00c1REA LATIN-1", "", 25.1), ("\u00d1AME", "", 28.7)]),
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


class Sim:
    """Changes the simulator behind the running test server (GTN_STUB_SCRIPT, see stub_main.cpp)."""

    def __init__(self, folder):
        self.script, self.plan, self.n = folder / "script.txt", folder / "plan.fms", 0

    def run(self, *lines, wait=0.4):
        self.n += 1
        temporary = self.script.with_suffix(".new")
        temporary.write_text("\n".join((*lines, f"# {self.n}")) + "\n")
        temporary.replace(self.script)
        time.sleep(wait)

    def load(self, header, rows, leg, fix, wait=1.5):
        self.plan.write_text(f"I\n1100 Version\nCYCLE 2406\n{header}NUMENR {len(rows)}\n" + "".join(r + "\n" for r in rows))
        self.run(f"plan {self.plan}", f"leg {leg}", f"text sim/cockpit2/radios/indicators/gps_nav_id {fix}",
                 "number sim/cockpit2/radios/indicators/gps_dme_distance_nm 10", wait=wait)


def check_flight_category(binary, failures):
    cases = {"9999 BKN008CB 26/23 Q1010": "IFR", "9999 BKN004TCU 26/23 Q1010": "LIFR", "9999 OVC030 26/23 Q1010": "MVFR",
             "9999 OVC031 26/23 Q1010": "VFR", "5SM CLR 26/23 A3000": "MVFR", "6SM CLR 26/23 A3000": "VFR",
             "9999 FEW008CB BKN040 26/23 Q1010": "VFR", "9999 FEW030 26/23 Q1010 TEMPO 2000 BKN006": "VFR",
             "2000 BKN006 26/23 Q1010 BECMG 9999 NSC": "IFR", "9999 BKN008/// 26/23 Q1010": "IFR"}
    for metar, want in cases.items():
        got = subprocess.run([binary, "--flight-category", "MPDA 081300Z 24008KT " + metar], capture_output=True, text=True).stdout.strip()
        if got != want:
            failures.append(f"flight category of {metar}: {got}, expected {want}")
    print(f"{len(cases)} flight categories checked")


def check_flight_levels(install, failures):
    """Altitude limits given as flight levels, on a made-up procedure in the sample database's row format."""
    row = "APPCH:0{}0,R,R09,,{},MP,P,C,E  {},,,{},,,,,,,,,,,{},{},{},,,,,,,;"
    (install / "Resources" / "default data" / "CIFP" / "MPBO.dat").write_text("\n".join([
        row.format(1, "ENLIX", "A", "IF", "+", "FL180", ""), row.format(2, "CRUSH", "F", "TF", "B", "10000", "FL190"),
        row.format(3, "DILUT", "M", "TF", "-", "09000", "")]) + "\n")
    got = [leg["constraint"] for leg in json.loads(fetch("/procedure?airport=MPBO&approach=R09")[2])["common"]]
    if got != ["+FL180", "FL190\u201310000 ft", "-9000 ft"]:
        failures.append(f"flight levels: {got}")


def check_airways(sim, failures):
    """Load Airway over waypoints already in the plan, and edits inside an airway (V1: AWYA, AWYB, AWYC, see main)."""
    def edit(what, want, **msg):
        revision = json.loads(fetch("/route")[2])["revision"]
        status, _, _, reason = fetch("/control", json.dumps(dict(msg, action="route", revision=revision)).encode())
        got = [(r["id"], r["via"]) for r in json.loads(fetch("/route")[2])["enroute"]]
        if status != 204 or got != want:
            failures.append(f"airway, {what}: {status} {reason} {got}")

    def load(*rows):
        sim.load("ADEP MPBO\nADES MPDA\n", ["1 MPBO ADEP 0 9.3409 -82.2508", *rows, "1 MPDA ADES 0 8.391 -82.435"], 1, "AWYA")

    ends = lambda *rows: [("MPBO", "ADEP"), *rows, ("MPDA", "ADES")]
    a, b, c = "11 AWYA DRCT 0 9.0 -78.0", "11 AWYB {} 0 9.0 -77.5", "11 AWYC {} 0 9.0 -77.0"
    loaded = ends(("AWYA", "DRCT"), ("AWYB", "V1"), ("AWYC", "V1"))
    load(a, c.format("DRCT"))
    edit("exit already next", loaded, op="airway", index=1, airway="V1", exit="AWYC:MP:11")
    load(a, b.format("DRCT"), c.format("DRCT"))
    edit("all of it already there", loaded, op="airway", index=1, airway="V1", exit="AWYC:MP:11")
    edit("remove inside", ends(("AWYA", "DRCT"), ("AWYC", "DRCT")), op="remove", index=2)
    load(a, b.format("V1"), c.format("V1"))
    edit("along track inside", ends(("AWYA", "DRCT"), ("AT001", "DRCT"), ("AWYB", "DRCT"), ("AWYC", "V1")), op="along", index=1, nm=10)
    print("4 airway edits checked")


def check_flight(sim, failures):
    """Things that change during a flight: distance to destination, the Direct-To marker, time in the air, altitude capture."""
    def expect(what, got, want):
        ok = abs(got - want) < 0.2 if isinstance(want, float) and isinstance(got, (int, float)) else got == want
        if not ok:
            failures.append(f"{what}: {got!r}, expected {want!r}")

    cockpit = lambda: json.loads(fetch("/cockpit")[2])
    route = lambda: json.loads(fetch("/route")[2])

    # Distance to the destination, en route, with and without procedures loaded. DAV is 10 NM ahead.
    rows = ["1 MPBO ADEP 0 9.3409 -82.2508", "3 DAV DRCT 0 8.8 -82.4371", "1 MPDA ADES 0 8.391 -82.435"]
    approach = "APP R04\nAPPTRANS ENLIX\n"
    distances = {}
    for name, extra in (("no procedure", ""), ("SID", "SID TEST1\n"), ("STAR", "STAR TEST1\n"), ("approach", approach)):
        sim.load("ADEP MPBO\n" + extra + "ADES MPDA\n", rows, 1, "DAV")
        distances[name] = cockpit()["destDistance"]
    expect("distance to destination", distances["no procedure"], 34.56)
    expect("... with a SID", distances["SID"], 34.56)
    expect("... with a STAR", distances["STAR"], 34.56)
    # Along the approach (ENLIX, CRUSH, DILUT) to its missed approach point, not straight to the airport.
    data = json.loads(fetch("/procedure?airport=MPDA&approach=R04")[2])
    at, along = (8.8, -82.4371), 10.0
    for fix in ("ENLIX", "CRUSH", "DILUT", "RW04"):
        to = data["coords"][fix]
        h = (math.sin(math.radians(to[0] - at[0]) / 2) ** 2
             + math.cos(math.radians(at[0])) * math.cos(math.radians(to[0])) * math.sin(math.radians(to[1] - at[1]) / 2) ** 2)
        along, at = along + 2 * 3440.065 * math.asin(math.sqrt(h)), to
    expect("... with an approach", distances["approach"], along)
    # A leg without a position (a heading to fly) does not send the distance round the world.
    sim.load("ADEP MPBO\nSID TEST1\nADES MPDA\n", [rows[0], rows[1], "28 VECT DRCT 0 0 0", rows[2]], 1, "DAV")
    expect("... past a leg without a position", cockpit()["destDistance"], 34.56)

    # Direct-To: kept while the GPS flies to it, dropped once it has moved on, and by a new flight.
    def direct_to_dav():
        body = {"action": "route", "op": "to-leg", "segment": 0, "index": 1, "id": "DAV", "revision": route()["revision"]}
        expect("Direct-To DAV", fetch("/control", json.dumps(body).encode())[0], 204)

    fly = lambda fix, leg, wait: sim.run(f"text sim/cockpit2/radios/indicators/gps_nav_id {fix}", f"leg {leg}", wait=wait)
    sim.load("ADEP MPBO\nADES MPDA\n", rows, 1, "DAV")
    direct_to_dav()
    time.sleep(4.5)
    expect("Direct-To while flying to it", (route().get("direct") or {}).get("id"), "DAV")
    fly("MPDA", 2, 4.5)
    expect("Direct-To after passing it", route().get("direct"), None)
    fly("DAV", 1, 1.5)
    expect("an old Direct-To when its waypoint is active again", route().get("direct"), None)
    direct_to_dav()
    sim.run("message 103", wait=1)  # XPLM_MSG_AIRPORT_LOADED
    expect("Direct-To in a new flight", route().get("direct"), None)

    # Time in the air, with no page open: a new flight on the ground, lift-off at 14:40, a bounce, landing, a second lift-off.
    ground, clock = "number sim/flightmodel/failures/onground_any", "number sim/time/total_flight_time_sec"
    before = cockpit()["flightId"]
    sim.run(f"{ground} 1", f"{clock} 5", "number sim/time/zulu_time_sec 52800")
    now = cockpit()
    expect("a new flight", (now["flightId"] != before, now["airSec"], now["departUtc"]), (True, 0, None))
    sim.run(f"{ground} 0", f"{clock} 100")
    sim.run(f"{clock} 101")
    sim.run(f"{ground} 1", f"{clock} 102")
    expect("a bounce", (cockpit()["airSec"], cockpit()["liftoffs"]), (0, 0))
    sim.run(f"{ground} 0", f"{clock} 200")
    sim.run(f"{clock} 1300", "number sim/time/zulu_time_sec 53900")
    now = cockpit()
    expect("in the air", (now["airSec"], now["departUtc"], now["liftoffs"], now["flying"]), (1100, 52800, 1, True))
    sim.run(f"{ground} 1", f"{clock} 1400")
    sim.run(f"{clock} 2000")
    expect("after landing", (cockpit()["airSec"], cockpit()["flying"]), (1200, False))
    sim.run(f"{ground} 0", "number sim/time/zulu_time_sec 54600")
    sim.run(f"{clock} 2010")
    now = cockpit()
    expect("a second leg", (now["airSec"], now["departUtc"], now["liftUtc"], now["liftoffs"]), (1210, 52800, 54600, 2))

    # IAS in level flight, 2,000 ft below the selected altitude, arms altitude capture.
    autopilot = "number sim/cockpit2/autopilot/"
    sim.run(f"{autopilot}speed_status 2", f"{autopilot}altitude_dial_ft 5000", "number sim/cockpit2/gauges/indicators/altitude_ft_pilot 3000",
            "number sim/cockpit2/gauges/indicators/vvi_fpm_pilot 0")
    expect("altitude capture before IAS", cockpit()["ALT"], 0)
    fetch("/control", json.dumps({"action": "IAS"}).encode())
    time.sleep(0.3)
    expect("altitude capture after IAS in level flight", cockpit()["ALT"], 1)

    # A SimCoders REP single: the 2 engines page and Fuel Planning read REP's engine, as the 1 engine page does.
    rep = "simcoders/rep/"
    sim.run(f"number {rep}indicators/fuel/fuel_flow_0 0.0126", f"array {rep}engine_0/CHTs_f 350 360 370 380 390 395",
            f"number {rep}cockpit2/gauges/indicators/oil_temp_f_0 185", "message 102")  # XPLM_MSG_PLANE_LOADED
    one, both = json.loads(fetch("/engine")[2]), json.loads(fetch("/engines-state")[2])
    expect("REP fuel flow", both["fuel"]["flow"], 16.67)
    expect("REP readings", (both["fuel"]["flow"], both["fuel"]["minutes"], both["engines"][0]["flow"], both["engines"][0]["oilT"], both["limits"]),
           (one["flow"], one["minutes"], one["flow"], one["oilT"], one["limits"]))
    expect("REP cylinders", (both["cylinders"], both["engines"][0]["cht"]), (6, 395))
    print("flight checked: destination distance, Direct-To, time in the air, altitude capture, REP engine")


def main(binary):
    expected = json.loads((HERE / "expected.json").read_text())
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        install, plugin = Path(tmp) / "X-Plane 12", Path(tmp) / "plugins" / "GTN750"
        shutil.copytree(HERE / "fixture" / "xplane", install)
        # The user's own airspace files: UTF-8 with and without a byte order mark, and Windows-1252.
        custom = install / "Custom Data" / "Airspaces"
        custom.mkdir(parents=True)
        (custom / "utf8.txt").write_bytes("\ufeffAC Q\nAN ZONA \u00c9PSILON\nAL SFC\nAH 3000ft MSL\nV X=08:18:00 N 082:10:00 W\nDC 1\n".encode())
        (custom / "plain.txt").write_bytes("AC Q\nAN \u00d1AME\nAL SFC\nAH 3000ft MSL\nV X=08:18:00 N 082:00:00 W\nDC 1\n".encode())
        (custom / "latin1.txt").write_bytes("AC P\r\nAN \u00c1REA LATIN-1\r\nAL SFC\r\nAH FL050\r\nV X=08:36:00 N 082:12:00 W\r\nDC 0.2\r\n".encode("cp1252"))
        # An airway of its own, on made-up fixes.
        data, fixes = install / "Resources" / "default data", (("AWYA", -78.0), ("AWYB", -77.5), ("AWYC", -77.0))
        lines = (data / "earth_fix.dat").read_text().splitlines()
        lines[3:3] = [f" 9.000000000 {lon:.9f} {name} ENRT MP 4530263" for name, lon in fixes]
        (data / "earth_fix.dat").write_text("\n".join(lines) + "\n")
        (data / "earth_awy.dat").write_text("I\n1100 Version\n\n" + "".join(
            f"{one} MP 11 {two} MP 11 N 1 0 180 V1\n" for (one, _), (two, _) in zip(fixes, fixes[1:])) + "99\n")
        (plugin / "lin_x64").mkdir(parents=True)
        (plugin / "web").symlink_to(REPO, target_is_directory=True)
        (plugin / "settings.txt").write_text("port=8751\n")
        env = dict(os.environ, GTN_XPLANE=str(install) + "/", GTN_PLUGIN_PATH=str(plugin / "lin_x64" / "GTN750.xpl"),
                   GTN_STUB_SCRIPT=str(Path(tmp) / "script.txt"))
        server = subprocess.Popen([binary], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            wait()
            check_flight_category(binary, failures)
            check_requests(expected["requests"], failures)
            check_edits(expected["edits"], failures)
            check_elevations(failures)
            check_guards(failures)
            check_weather(failures)
            check_airspaces(failures)
            check_flight_levels(install, failures)
            sim = Sim(Path(tmp))
            check_airways(sim, failures)
            check_flight(sim, failures)
        finally:
            server.terminate()
            server.wait(timeout=10)
    for f in failures:
        print("FAIL", f)
    print("OK" if not failures else f"{len(failures)} failures")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
