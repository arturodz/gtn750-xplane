"""Run on the X-Plane host with Python 3."""
import json
import math
import os
import sys
import secrets
import ipaddress
import time
import threading
import socket
import cockpit
import re
import subprocess
from mapdata import airport_layout, shaded_relief, navigation_tiles, airport_tiles, imagery, water, map_context, destination_distance
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
REFS = ["sim/flightmodel/position/" + key for key in ("latitude", "longitude", "elevation", "true_psi")]


from navigation import airway_choices, lookup, terminal, route_state, make_edit
from mapdata import elevation_tile
from navdata import airports, procedure
from urllib.parse import parse_qs, urlsplit


def read_api(path):
    with urlopen("http://127.0.0.1:8086/api/v1/datarefs" + path, timeout=1) as response:
        return json.load(response)["data"]


def position():
    live = cockpit.state()
    return {"lat": live["lat"], "lon": live["lon"], "heading": live["truePsi"], "feet": round(live["elevation"] / 0.3048)}


_cycle_stamp = None


def reload_navdata(install):
    """Drop cached navigation data when a new cycle has been installed."""
    global _cycle_stamp
    import navdata, navigation, mapdata
    try:
        stamp = (navdata.directory(install) / "earth_fix.dat").stat().st_mtime_ns
    except (OSError, ValueError):
        return
    if _cycle_stamp not in (None, stamp):
        for module in (navdata, navigation, mapdata):
            for item in vars(module).values():
                if hasattr(item, "cache_clear"):
                    item.cache_clear()
    _cycle_stamp = stamp


class RouteConflict(Exception):
    pass


class Handler(BaseHTTPRequestHandler):
    def allowed(self):
        """Devices on the local network may control the sim; --require-key restores pairing."""
        if secrets.compare_digest(self.headers.get("X-Panel-Key", ""), self.server.key):
            return True
        return not self.server.require_key and ipaddress.ip_address(self.client_address[0].split("%")[0]).is_private

    def log_request(self, code="-", size="-"):
        if code == 200 and self.path.split("?")[0] in ("/g5-state","/cockpit","/position","/route","/engine"):
            return
        super().log_request(code, size)

    def bridge(self,folder,args,token):
        tmp = folder / "request.tmp"
        tmp.write_text("\n".join(map(str,args))+"\n")
        tmp.replace(folder / "request.txt")
        cockpit.command("gtn_training/request")
        path = folder / "result.txt"
        deadline = time.monotonic()+3
        while time.monotonic()<deadline:
            result = path.read_text().splitlines() if path.exists() else []
            if result[:1] == [token]:
                break
            time.sleep(.05)
        else:
            raise RuntimeError("Native bridge timed out")
        if result[1] != "OK":
            raise RouteConflict(result[1].split(": ")[-1])

    def flight_route(self):
        folder=self.server.install/"Output/GTNTraining"
        _,state=route_state((folder/"route.txt").read_text())
        # Recover the last accepted Direct-To even when Safari rejoins mid-flight.
        marker=folder/"direct.txt"
        if marker.exists():
            value=marker.read_text().split()
            if len(value)==3:state["direct"]=dict(id=value[0],lat=float(value[1]),lon=float(value[2]))
            return state
        req=(folder/"request.txt")
        result=(folder/"result.txt")
        if req.exists() and result.exists():
            args=req.read_text().splitlines()
            if len(args)>=8 and result.read_text().splitlines()==[args[0],"OK"] and args[1]=="route":
                if args[2]=="direct":
                    state["direct"]=dict(id=args[5],lat=float(args[6]),lon=float(args[7]))
                elif args[2]=="to-leg":
                    state["direct"]=next((r for r in state["legs"] if r["segment"]==int(args[3]) and r["index"]==int(args[4]) and r["id"]==args[5]),None)
        return state

    def do_POST(self):
        if self.path != "/control":
            return self.send_error(404)
        if not self.allowed():
            return self.send_error(403)
        action=None
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048:
                raise ValueError()
            msg = json.loads(self.rfile.read(size))
            if not isinstance(msg, dict) or not isinstance(msg.get("action"), str):
                raise ValueError()
            with self.server.control_lock:
                action = msg["action"]
                value = msg.get("value")
                if action in ("load-approach", "activate-approach", "direct-to"):
                    proc = procedure(self.server.install, msg["airport"], msg["procedure"])
                    transition_name = msg.get("transition")
                    entry = proc["transitions"].get(transition_name, [])
                    if not proc["runway"] or not (entry or transition_name == "Vectors"):
                        raise ValueError()
                    if action == "direct-to":
                        if value not in {leg["fix"] for leg in entry + proc["common"] if leg["fix"]}:
                            raise ValueError()
                    elif value != transition_name or (action == "activate-approach" and value=="Vectors" and not proc["faf"]):
                        raise ValueError()
                    folder = self.server.install / "Output/GTNTraining"
                    token = secrets.token_hex(8)
                    args = [token,action,proc["airport"],proc["procedure"],proc["runway"],transition_name,
                            proc["faf"],entry[0]["fix"] if entry else "",value,proc.get("datum_lat",proc["coords"][proc["runway"]][0]),
                            proc.get("datum_lon",proc["coords"][proc["runway"]][1])]
                    self.bridge(folder,args,token)
                elif action=="route":
                    folder=self.server.install/"Output/GTNTraining"
                    snapshot=(folder/"route.txt").read_text()
                    raw,state=route_state(snapshot)
                    if msg.get("revision")!=state["revision"]:
                        raise RouteConflict("Flight plan changed. Reopen Flight Plan")
                    op=msg["op"]
                    args=["route",op,"0","0","","0","0"]
                    if op=="direct":
                        pt=msg["point"]
                        matches=[r for r in state["legs"] if r["id"]==pt["id"] and abs(r["lat"]-pt["lat"])<.001 and abs(r["lon"]-pt["lon"])<.001]
                        if len(matches)==1:
                            op="to-leg"
                            msg.update(segment=matches[0]["segment"],index=matches[0]["index"])
                            args[1]=op
                    if op in ("leg","to-leg"):
                        row=next((r for r in state["legs"] if r["segment"]==msg.get("segment") and r["index"]==msg.get("index")),None)
                        if not row or not row["id"]:raise ValueError("Unknown leg")
                        args[2:5]=[row["segment"],row["index"],row["id"]]
                    else:
                        (folder/"route-next.fms").write_text(make_edit(self.server.install,raw,msg))
                        if op in ("direct","hold"):
                            p=msg["point"];args[4:]=[p["id"],p["lat"],p["lon"]]
                            args[1]="direct"
                    (folder/"route-expected.txt").write_text(snapshot)
                    token=secrets.token_hex(8)
                    self.bridge(folder,[token,*args],token)
                elif action == "gps-obs":
                    live=cockpit.state()
                    if live["CDI"]!=2 or not live["gpsFix"] or value!=live["seq"]:
                        raise RouteConflict("Check GPS source and active leg")
                    # The normal C172 G1000 PFD maps OBS and SUSP to softkey 5.
                    cockpit.command("sim/GPS/g430n1_obs" if cockpit.aircraft_path() == cockpit.REP_C210 else "sim/GPS/g1000n1_softkey5")
                    ref=cockpit.ids("datarefs",[cockpit.REFS["seq"]])[cockpit.REFS["seq"]]
                    for _ in range(10):
                        time.sleep(.1)
                        if cockpit.api(f"datarefs/{ref}/value")!=value: break
                    else:
                        raise RouteConflict("Check OBS or SUSP on the pilot GPS")
                elif action == "missed-approach":
                    live = cockpit.state()
                    current = (self.server.install / "Output/GTNTraining/transition.txt").read_text().splitlines()
                    mapfix = procedure(self.server.install,current[3],current[4])["mapFix"] if len(current)>4 and current[4] else ""
                    if not mapfix or live["gpsFix"] != mapfix or live["seq"] != 2 or live["CDI"] != 2:
                        return self.send_error(409, "GPS must be suspended at the missed approach point")
                    cockpit.command("sim/GPS/g430n1_obs" if cockpit.aircraft_path() == cockpit.REP_C210 else "sim/GPS/g1000n1_softkey5")
                    for _ in range(10):
                        time.sleep(.15)
                        if cockpit.state()["seq"] != 2:
                            break
                    else:
                        return self.send_error(409, "Check SUSP on the pilot GPS")
                elif action in ("transfer_com1", "transfer_nav1"):
                    radio = action.split("_")[1]
                    cockpit.control(radio + "_standby_khz", value)
                    cockpit.control("swap_" + radio, None)
                else:
                    if action=="VNAV":
                        status=cockpit.ids("datarefs",[cockpit.REFS["VNAV"]])[cockpit.REFS["VNAV"]]
                        path=f"datarefs/{status}/value"
                        old=cockpit.api(path)
                        cockpit.control(action,value)
                        for _ in range(10):
                            time.sleep(.1)
                            new=cockpit.api(path)
                            if bool(old)!=bool(new):break
                        self.log_message("G1000 VNV: %s -> %s",old,new)
                        if old==new==0:
                            raise RouteConflict("VNAV did not arm. Check the active VNV profile on the G1000.")
                    else:
                        cockpit.control(action, value)
        except RouteConflict as e:
            return self.send_error(409,str(e))
        except ValueError as e:
            return self.send_error(400, re.sub(r"[^A-Za-z0-9 .,-]", "", str(e))[:100] if action=="route" else "Invalid control value")
        except (OSError, RuntimeError, KeyError, TypeError):
            return self.send_error(503, "Check aircraft state before retrying")
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path == "/":
            data, mime = (ROOT / "index.html").read_bytes(), "text/html; charset=utf-8"
        elif self.path in ("/g5","/g5.js"):
            file="g5.html" if self.path=="/g5" else "g5.js"
            data,mime=(ROOT/file).read_bytes(),"text/html; charset=utf-8" if file.endswith(".html") else "text/javascript"
        elif self.path in ("/pair", "/pair-g5") and self.client_address[0] == "127.0.0.1" and self.headers.get("Host") in ("localhost:8750", "127.0.0.1:8750"):
            if self.path == "/pair-g5":
                data = f'http://{socket.gethostname().split(".")[0]}.local:8750/g5#key={self.server.key}'.encode()
            else:
                data = (f'Open on iPad: http://{socket.gethostname().split(".")[0]}.local:8750/#key={self.server.key}\n\n'
                        'For a full screen without Safari tabs: Share > Add to Home Screen, then open it from the Home Screen.').encode()
            mime = "text/plain"
        elif match := re.fullmatch(r"/map/layout/([A-Za-z0-9_-]{1,12})", self.path):
            try:
                data = json.dumps(airport_layout(self.server.install,match[1]),separators=(",",":")).encode()
                mime = "application/json"
            except KeyError:
                return self.send_error(404)
        elif match := re.fullmatch(r"/map/(terrain|relief|airports|water|context|fixes)/(-?\d{1,2})/(-?\d{1,3})", self.path):
            layer,lat,lon=match.groups()
            try:
                if layer=="terrain":
                    data,mime=imagery(self.server.install,int(lat),int(lon)),"image/jpeg"
                elif layer=="relief":
                    data,mime=shaded_relief(self.server.install,int(lat),int(lon)),"image/jpeg"
                elif layer=="fixes":
                    data,mime=json.dumps(navigation_tiles(self.server.install).get((int(lat),int(lon)),[])).encode(),"application/json"
                elif layer=="context":
                    data,mime=map_context(int(lat),int(lon)),"application/json"
                elif layer=="water":
                    data,mime=json.dumps(water(self.server.install,int(lat),int(lon)),separators=(",",":")).encode(),"application/json"
                else:
                    data,mime=json.dumps(airport_tiles(self.server.install).get((int(lat),int(lon)),[])).encode(),"application/json"
            except (ValueError,FileNotFoundError):
                return self.send_error(404)
            except (OSError,subprocess.SubprocessError):
                return self.send_error(503)
        elif self.path in ("/practice.js","/navigation.js","/waypoints.js","/coast.json"):
            data = (ROOT / self.path[1:]).read_bytes()
            mime = "text/javascript" if self.path.endswith(".js") else "application/json"
        elif self.path in ("/mpda-rnp04.pdf", "/mpda-vor04.pdf"):
            data, mime = (ROOT / "references" / self.path[1:]).read_bytes(), "application/pdf"
        elif self.path in ("/fonts/DejaVuSansCondensed.ttf", "/fonts/DejaVuSansCondensed-Bold.ttf", "/manifest.json"):
            data = (ROOT / self.path[1:]).read_bytes()
            mime = "font/ttf" if self.path.endswith(".ttf") else "application/manifest+json"
        elif self.path in ("/panel.css", "/gtn.css", "/home-icons.webp", "/dto-icons.webp", "/gtn-softkeys.webp", "/xpdr-face.webp", "/wpt-frames.webp"):
            data = (ROOT / self.path[1:]).read_bytes()
            mime = "text/css" if self.path.endswith(".css") else "image/webp"
        elif self.path == "/pairing.js":
            data = b"const panelOpen=%s;\n" % (b"false" if self.server.require_key else b"true") + (ROOT / "pairing.js").read_bytes()
            mime = "text/javascript"
        elif self.path == "/cockpit.js":
            data, mime = (ROOT / "cockpit.js").read_bytes(), "text/javascript"
        elif urlsplit(self.path).path in ("/airports","/procedure", "/position", "/cockpit","/route","/points","/terminal","/elevation","/airways","/g5-state","/engine"):
            try:
                query = parse_qs(urlsplit(self.path).query)
                endpoint=urlsplit(self.path).path
                if endpoint in ("/airports","/procedure","/points","/terminal","/airways"):
                    reload_navdata(self.server.install)
                q=lambda k,default="": query.get(k,[default])[0]
                if endpoint=="/g5-state":
                    payload=cockpit.g5_state()
                    payload["paired"]=self.allowed()
                elif endpoint=="/engine":
                    payload=cockpit.engine_monitor(self.server.install)
                elif endpoint=="/route":
                    payload=self.flight_route()
                elif endpoint=="/elevation":
                    payload=elevation_tile(self.server.install,int(q("lat")),int(q("lon")))
                elif endpoint=="/airways":
                    _,state=route_state((self.server.install/"Output/GTNTraining/route.txt").read_text())
                    i=int(q("index"));rows=state["enroute"]
                    if not 0<=i<len(rows):raise ValueError()
                    result=airway_choices(self.server.install,rows[i],q("airway"))
                    payload=list(result)
                elif endpoint=="/terminal":
                    payload=terminal(self.server.install,q("airport"),q("family"))
                elif endpoint=="/points":
                    payload=lookup(self.server.install,q("q"),int(q("kind","0")),float(q("lat")),float(q("lon")),q("nearest")=="1",q("info")=="1")
                elif endpoint == "/airports":
                    q = query.get("q",[""])[0].strip().upper()
                    index = airports(self.server.install)
                    matches = sorted((code for code in index if q and (code.startswith(q) or q in index[code]["name"].upper())),key=lambda code:(code!=q,not code.startswith(q),code))
                    payload = [{"airport":code,"name":index[code]["name"]} for code in matches[:40]]
                elif urlsplit(self.path).path == "/procedure":
                    try:
                        payload = procedure(self.server.install,query.get("airport",["MPDA"])[0],query.get("approach",[None])[0])
                    except KeyError:
                        return self.send_error(404)
                elif self.path == "/cockpit":
                    payload = cockpit.state()
                    transition = self.server.install / "Output/GTNTraining/transition.txt"
                    info = transition.read_text().splitlines() if transition.is_file() else []
                    payload["transition"] = info[0] if len(info)>4 else ""
                    payload["airport"] = info[3] if len(info)>3 else ""
                    payload["procedure"] = info[4] if len(info)>4 else ""
                    payload["legIndex"] = int(info[1]) if len(info) >= 2 else -1
                    try:
                        payload["destDistance"]=destination_distance(self.server.install,payload,info)
                    except (ValueError, KeyError, OSError):
                        payload["destDistance"]=None
                    payload["hasEnroute"] = len(info) >= 3 and int(info[2]) > 0
                else:
                    payload = position()
            except (OSError, ValueError, KeyError, IndexError, TypeError):
                self.send_error(503)
                return
            data, mime = json.dumps(payload).encode(), "application/json"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    # Several displays poll at once; the default backlog of 5 drops connections under that load.
    ThreadingHTTPServer.request_queue_size = 128
    server = ThreadingHTTPServer(("", 8750), Handler)
    args = [a for a in sys.argv[1:] if a != "--require-key"]
    server.require_key = "--require-key" in sys.argv
    server.install = Path(args[0]).expanduser() if args else Path.home() / "X-Plane 12"
    keyfile = ROOT / ".panel-key"
    if not keyfile.exists():
        with open(keyfile, "x", opener=lambda path, flags: os.open(path, flags, 0o600)) as f:
            f.write(secrets.token_urlsafe(24))
    server.key = keyfile.read_text().strip()
    server.control_lock = threading.Lock()
    airports(server.install)
    server.serve_forever()
