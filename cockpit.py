"""Allowlisted C172 cockpit controls for the local X-Plane Web API."""
import json
from functools import lru_cache
import base64
import math
import socket
import struct
import threading
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

RADIO = "sim/cockpit2/radios/actuators/"
AP = "sim/cockpit2/autopilot/"
MODES = {"AP": "servos_on", "HDG": "heading_status", "NAV": "nav_status",
         "APR": "approach_status", "ALT": "altitude_hold_status", "VS": "vvi_status"}
REFS = {key: AP + ref for key, ref in MODES.items()}
REFS.update({"verticalPath": AP+"glideslope_status","bug": AP+"heading_dial_deg_mag_pilot", "altitude": AP+"altitude_dial_ft", "vs": AP+"vvi_dial_fpm", "MIC": RADIO + "audio_com_selection", "CDI": RADIO + "HSI_source_select_pilot",
             "gpsFix": "sim/cockpit2/radios/indicators/gps_nav_id",
             "nav1HasDme": "sim/cockpit2/radios/indicators/nav1_has_dme",
             "nav1DmeNm": "sim/cockpit2/radios/indicators/nav1_dme_distance_nm",
             "nav1DmeId": "sim/cockpit2/radios/indicators/nav1_dme_id",
             "nav1Id": "sim/cockpit2/radios/indicators/nav1_nav_id",
             "distance": "sim/cockpit2/radios/indicators/gps_dme_distance_nm",
             "seq": "sim/cockpit/radios/gps_sequencing"})
REFS.update({"senseAlt":"sim/cockpit2/gauges/indicators/altitude_ft_pilot",
             "senseHdg":"sim/cockpit2/gauges/indicators/heading_AHARS_deg_mag_pilot",
             "senseTrk":"sim/cockpit2/gauges/indicators/ground_track_mag_pilot",
             "senseGs":"sim/flightmodel/position/groundspeed"})
REFS["FD"] = AP+"flight_director_command_bars_pilot"
REFS["utc"] = "sim/time/zulu_time_sec"
REFS.update(xpdrCode=RADIO+"transponder_code",xpdrMode=RADIO+"transponder_mode",
            xpdrIdent="sim/cockpit2/radios/indicators/transponder_id",trueTrack="sim/flightmodel/position/hpath",
            desiredTrack="sim/cockpit/radios/gps_course_degtm")
REFS["gpsDots"] = "sim/cockpit2/radios/indicators/gps_hdef_dots_pilot"
REFS["bearing"] = "sim/cockpit2/radios/indicators/gps_bearing_deg_mag"
REFS["ias"] = AP+"airspeed_dial_kts"
REFS["verticalMode"] = AP+"altitude_mode"
REFS.update(lat="sim/flightmodel/position/latitude", lon="sim/flightmodel/position/longitude",
            elevation="sim/flightmodel/position/elevation", truePsi="sim/flightmodel/position/true_psi",
            magVar="sim/flightmodel/position/magnetic_variation", cdiScale="sim/cockpit/radios/gps_cdi_sensitivity",
            nmPerDot="sim/cockpit/radios/gps_hdef_nm_per_dot")
TARGETS = {"bug": (0,360), "altitude": (-1000,99999), "vs": (-9999,9999), "ias": (1,999)}
for radio in ("com1", "nav1"):
    suffix = "_833" if radio == "com1" else ""
    for prefix in ("", "standby_"):
        REFS[radio + "_" + (prefix or "active_") + "khz"] = RADIO + radio + "_" + prefix + "frequency_hz" + suffix
for rx in ("com1", "com2", "nav1", "nav2"):
    REFS["listen_" + rx] = RADIO + "audio_selection_" + rx
COMMANDS = dict(zip(MODES, ("servos_toggle", "heading", "NAV", "approach", "altitude_hold", "vertical_speed")))
COMMANDS = {k: "sim/autopilot/" + v for k, v in COMMANDS.items()}
for radio in ("com1", "nav1"):
    COMMANDS["swap_" + radio] = "sim/radios/" + radio + "_standy_flip"
for key in ("heading_up","heading_down","altitude_up","altitude_down","vertical_speed_up","vertical_speed_down"):
    COMMANDS[key] = "sim/autopilot/" + key
REFS["VNAV"] = AP+"vnav_status"
COMMANDS["VNAV"] = "sim/GPS/g1000n3_vnv"
COMMANDS["ident"] = "sim/transponder/transponder_ident"
COMMANDS["TOGA"] = "sim/autopilot/take_off_go_around"
COMMANDS["FD"] = "sim/autopilot/fdir_command_bars_toggle"
COMMANDS["IAS"] = "sim/autopilot/level_change"
COMMANDS.update(LVL="sim/autopilot/return_to_level", TRK="sim/autopilot/trkfpa", YD="sim/systems/yaw_damper_toggle")
REFS.update(TRK=AP+"trk_fpa", YD="sim/cockpit2/switches/yaw_damper_on", lateralMode=AP+"heading_mode")
for mic in ("com1", "com2"):
    COMMANDS["mic_" + mic] = "sim/audio_panel/transmit_audio_" + mic


_ids = {}


def api(path, method="GET", body=None):
    req = Request("http://127.0.0.1:8086/api/v2/" + path, method=method,
                  headers={"Content-Type": "application/json"},
                  data=json.dumps(body).encode() if body is not None else None)
    try:
        with urlopen(req, timeout=3) as resp:
            raw = resp.read()
            return json.loads(raw)["data"] if method == "GET" else None
    except OSError:
        _ids.clear()  # ids are only stable within one X-Plane session
        raise


def ids(kind, names):
    names = list(names)
    missing = [n for n in names if (kind, n) not in _ids]
    if missing:
        for item in api(kind + "?" + urlencode({"filter[name]": missing}, doseq=True)):
            _ids[kind, item["name"]] = item["id"]
    return {n: _ids[kind, n] for n in names if (kind, n) in _ids}


STRINGS = ("gpsFix", "nav1DmeId", "nav1Id")


def text(key):
    try:
        ref = ids("datarefs", [REFS[key]])[REFS[key]]
    except KeyError:
        if key == "nav1Id":  # not resolvable while X-Plane is at the main menu
            return ""
        raise
    return base64.b64decode(api(f"datarefs/{ref}/value")).split(b"\x00")[0].decode("ascii", "replace")


def state():
    result = _cockpit_feed.read()
    result["IAS"] = 2 if result["verticalMode"] == 5 else 0
    result["LVL"] = 2 if result["AP"] and result["lateralMode"] == 0 and result["verticalMode"] in (3, 4) else 0
    for key in ("nav1_active_khz", "nav1_standby_khz"):
        result[key] *= 10
    return result


def command(name):
    command_id = ids("commands", [name])[name]
    api(f"command/{command_id}/activate", "POST", {"duration": 0})


def control(action, value):
    if action in COMMANDS:
        command(COMMANDS[action])
        return
    if type(value) is not int:
        raise ValueError("Expected integer")
    if action == "com1_standby_khz":
        valid = 118000 <= value <= 136990 and value % 5 == 0 and value % 25 != 20
    elif action == "nav1_standby_khz":
        valid = 108000 <= value <= 117950 and value % 50 == 0
        value //= 10
    elif action == "baro_hundredths":
        valid = 2200 <= value <= 3299
        value /= 100
    elif action == "xpdrCode":
        valid = 0 <= value <= 7777 and all(d in "01234567" for d in str(value))
    elif action == "xpdrMode":
        valid = value in (1,2,3)
    elif action == "CDI":
        valid = value in (0, 2)
    elif action in ("course","gps_obs"):
        valid = 0 <= value < 360
    elif action in TARGETS:
        low, high = TARGETS[action]
        valid = low <= value <= high
        if action == "bug":
            value %= 360
    elif action.startswith("listen_") and action in REFS:
        valid = value in (0, 1)
    else:
        raise ValueError("Unknown control")
    if not valid:
        raise ValueError("Invalid frequency or switch value")
    if action == "baro_hundredths":
        name = "sim/cockpit2/gauges/actuators/barometer_setting_in_hg_pilot"
    elif action == "gps_obs":
        refs = ids("datarefs", [REFS["CDI"], REFS["seq"]])
        if (api(f"datarefs/{refs[REFS['CDI']]}/value") != 2 or
                api(f"datarefs/{refs[REFS['seq']]}/value") != 1):
            raise ValueError("Select GPS OBS on navigator")
        name = "sim/cockpit/radios/gps_obs_degm"
    elif action == "course":
        source = REFS["CDI"]
        receiver = api(f"datarefs/{ids('datarefs', [source])[source]}/value")
        if receiver not in (0, 1):
            raise ValueError("Select a VLOC source to adjust course")
        name = RADIO + f"nav{receiver+1}_obs_deg_mag_pilot"
    else:
        name = REFS[action]
    ref = ids("datarefs", [name])[name]
    api(f"datarefs/{ref}/value", "PATCH", {"data": value})
    actual = api(f"datarefs/{ref}/value")
    if action == "bug":
        actual %= 360
    if abs(actual-value) > (0.001 if action == "baro_hundredths" else 0.05):
        raise RuntimeError("Aircraft did not accept the selected value")


def g5_names():
    gauges = "sim/cockpit2/gauges/indicators/"
    hsi = "sim/cockpit2/radios/indicators/hsi_"
    names = {key: REFS[key] for key in ("senseAlt","senseHdg","bug","altitude","CDI","FD","AP","verticalMode","senseGs","distance","seq","nav1HasDme","nav1DmeNm")}
    names.update(track=REFS["senseTrk"], gpsBearing=REFS["bearing"],
                 nav1Bearing="sim/cockpit2/radios/indicators/nav1_bearing_deg_mag")
    names.update(nav2HasDme="sim/cockpit2/radios/indicators/nav2_has_dme",
                 nav2DmeNm="sim/cockpit2/radios/indicators/nav2_dme_distance_nm")
    names.update(pitch="sim/cockpit/gyros/the_ind_ahars_pilot_deg",
                 roll="sim/cockpit/gyros/phi_ind_ahars_pilot_deg",
                 speed=gauges+"airspeed_kts_pilot", vsi=gauges+"vvi_fpm_pilot",
                 slip=gauges+"slip_deg", baro="sim/cockpit2/gauges/actuators/barometer_setting_in_hg_pilot",
                 gpsObs="sim/cockpit/radios/gps_obs_degm", obs=RADIO+"hsi_obs_deg_mag_pilot", gpsCourse="sim/cockpit/radios/gps_course_degtm",
                 deviation=hsi+"hdef_dots_pilot", hasCourse=hsi+"display_horizontal_pilot",
                 toFrom=hsi+"flag_from_to_pilot", glide=hsi+"vdef_dots_pilot",
                 hasGlide=hsi+"display_vertical_pilot")
    names.update(fdPitch="sim/cockpit/autopilot/flight_director_pitch",
                 fdRoll="sim/cockpit/autopilot/flight_director_roll",
                 lateralMode=AP+"heading_mode", yawDamper="sim/cockpit2/switches/yaw_damper_on",
                 tas=gauges+"true_airspeed_kts_pilot", oat="sim/weather/aircraft/temperature_ambient_deg_c",
                 windSpeed=gauges+"wind_speed_kts", windHeading=gauges+"wind_heading_deg_mag")
    return names


REP_C210 = "Aircraft/T210M Centurion II REP/Car_Centurion.acf"


def aircraft_path():
    name = "sim/aircraft/view/acf_relative_path"
    ref = ids("datarefs", [name])[name]
    return base64.b64decode(api(f"datarefs/{ref}/value")).rstrip(b"\0").decode("utf-8", "replace").replace("\\", "/")


def g5_speeds():
    path = aircraft_path()
    if path == REP_C210:
        return dict(Vx=80, Vg=85, Vy=97, Vso=55, Vs1=68, Vfe=115, Vno=165, Vne=195)
    if path.replace("\\", "/") == "Aircraft/Cessna T210L/T210L.acf":
        # Factory T210L at 3800 lb. The normal takeoff procedure gives a rotation range.
        return dict(Vx=80, Vg=85, Vy=98, Vso=55, Vs1=68, Vfe=105, Vno=168, Vne=199)
    # Laminar C172 Pilot Operating Manual, Operational Speeds, p. 50.
    if path.replace("\\", "/") in (
        "Aircraft/Laminar Research/Cessna 172 SP/Cessna_172SP_G1000.acf",
        "Aircraft/Laminar Research/Cessna 172 SP/Cessna_172SP.acf",
    ):
        return dict(Vr=55, Vx=62, Vg=68, Vy=74, Vso=40, Vs1=48, Vfe=85, Vno=129, Vne=163)
    return None


class Feed:
    """Share one local X-Plane RREF subscription across displays."""
    def __init__(self, names, extra, period):
        self.names, self.extra, self.period = names, extra, period
        self.condition = threading.Condition()
        self.worker = None
        self.snapshot = None
        self.received = self.requested = 0

    def read(self):
        with self.condition:
            self.requested = time.monotonic()
            if self.worker is None:
                self.worker = threading.Thread(target=self.run, daemon=True)
                self.worker.start()
            def fresh():
                return self.snapshot is not None and time.monotonic() - self.received < .5
            if not self.condition.wait_for(fresh, timeout=1):
                raise OSError("X-Plane telemetry unavailable")
            return self.snapshot.copy()

    def run(self):
        names = self.names()
        keys = list(names)
        values = {}
        seen = {}
        extra_due = subscribe_due = 0
        extra = None
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(("127.0.0.1", 0))
            sock.settimeout(.25)
            def subscribe(rate):
                for index, name in enumerate(names.values()):
                    sock.sendto(struct.pack("<5sii400s", b"RREF", rate, index, name.encode()),
                                ("127.0.0.1", 49000))
            try:
                while time.monotonic() - self.requested < 10:
                    now = time.monotonic()
                    if now >= subscribe_due:
                        subscribe(20)
                        subscribe_due = now + 3
                    if now >= extra_due:
                        try:
                            extra = self.extra()
                        except (ValueError, OSError, KeyError):
                            extra = None
                        extra_due = now + self.period
                    try:
                        packet, peer = sock.recvfrom(8192)
                    except TimeoutError:
                        # Installations with a different UDP port can still use the local Web API.
                        try:
                            refs = ids("datarefs", names.values())
                            rest = {k: api(f"datarefs/{refs[n]}/value") for k, n in names.items()}
                        except (ValueError, OSError, KeyError):
                            continue
                        if extra is not None:
                            with self.condition:
                                self.received = time.monotonic()
                                self.snapshot = dict(rest, **extra, sampleTime=self.received)
                                self.condition.notify_all()
                        continue
                    if peer[0] != "127.0.0.1" or packet[:4] != b"RREF" or (len(packet)-5)%8:
                        continue
                    now = time.monotonic()
                    for index, value in struct.iter_unpack("<if", packet[5:]):
                        if 0 <= index < len(keys) and math.isfinite(value):
                            values[keys[index]] = value
                            seen[index] = now
                    if extra is not None and len(seen) == len(keys) and now-min(seen.values()) < .5:
                        with self.condition:
                            self.snapshot = dict(values, **extra, sampleTime=now)
                            self.received = now
                            self.condition.notify_all()
            finally:
                with self.condition:
                    self.snapshot = self.worker = None
                subscribe(0)


def _g5_extra():
    try:
        return {"speeds": g5_speeds()}
    except (ValueError, OSError, KeyError):
        return {"speeds": None}


_cockpit_feed = Feed(lambda: {k: v for k, v in REFS.items() if k not in STRINGS},
                     lambda: {k: text(k) for k in STRINGS}, .5)
_g5_feed = Feed(g5_names, _g5_extra, 3)


def g5_state():
    return _g5_feed.read()


def engine_monitor(install):
    indicators = "sim/cockpit2/engine/indicators/"
    names = {
        "rpm": indicators+"engine_speed_rpm", "map": indicators+"MPR_in_hg",
        "watts": indicators+"power_watts", "rated": "sim/aircraft/engine/acf_pmax_per_engine",
        "flow": indicators+"fuel_flow_kg_sec", "oilP": indicators+"oil_pressure_psi",
        "oilT": indicators+"oil_temperature_deg_C", "oilC": "sim/aircraft/engine/acf_oilT_is_C",
        "egt": "sim/flightmodel2/engines/EGT_CYL_cel", "cht": "sim/flightmodel2/engines/CHT_CYL_cel",
        "bus": "sim/cockpit2/electrical/bus_volts", "amps": "sim/cockpit2/electrical/battery_amps",
        "oat": "sim/weather/aircraft/temperature_ambient_deg_c", "path": "sim/aircraft/view/acf_relative_path",
        "used": "sim/cockpit2/fuel/fuel_totalizer_sum_kg", "remaining": "sim/flightmodel/weight/m_fuel_total",
        "engines": "sim/aircraft/engine/acf_num_engines",
        "itt": "sim/flightmodel2/engines/ITT_deg_cel", "critalt": "sim/aircraft/engine/acf_critalt",
        "type": "sim/aircraft/prop/acf_en_type",
    }
    refs = ids("datarefs", names.values())
    values = {k: api(f"datarefs/{refs[n]}/value") if n in refs else None for k,n in names.items()}
    def first(k):
        a = values[k]
        return a[0] if isinstance(a,list) and a and math.isfinite(a[0]) else None

    count, limits = 0, {}
    rated = first("rated")
    relative = ""
    if values["path"]:
        relative = base64.b64decode(values["path"]).rstrip(b"\0").decode("utf-8","replace")
        acf = (install / relative).resolve()
        if acf.suffix.lower()==".acf" and acf.is_relative_to(install.resolve()):
            try:
                count, limits, rated_hp = engine_profile(acf, acf.stat().st_mtime_ns)
                if relative.replace("\\", "/") in ("Aircraft/Cessna T210L/T210L.acf", REP_C210) and rated_hp:
                    # X-Plane includes available overboost in acf_pmax for this turbocharged engine.
                    rated = rated_hp * 745.699872
            except OSError:
                pass
    # US gallons of aviation gasoline, using the nominal 6.0 lb/US gal.
    kg_per_gal = 6 * .45359237
    watts = first("watts")
    oil = first("oilT")
    used, remaining, flows = values["used"], values["remaining"], values["flow"]
    n = values["engines"]
    flow = None
    if isinstance(n,int) and isinstance(flows,list) and 0<n<=len(flows):
        if all(math.isfinite(f) and f>=0 for f in flows[:n]):
            flow = sum(flows[:n]) * 3600 / kg_per_gal
            # X-Plane can leave a tiny positive flow after shutdown. Match the 0.1 GPH display.
            if flow < 0.05:
                flow = 0.0
    gallons = remaining/kg_per_gal if remaining is not None and math.isfinite(remaining) and remaining>=0 else None
    def cylinder_temps(k):
        return [t*1.8+32 if math.isfinite(t) else None for t in (values[k] or [])[:count]]
    if n != 1 and "flow" in limits:
        limits = {k:v for k,v in limits.items() if k != "flow"}
    # Turbocharged piston: reciprocating engine (acf_en_type 0/1) with a turbo critical altitude. X-Plane's ITT
    # (turbine inlet temperature) indicator is only meaningful then; the C172 and other normally aspirated aircraft get none.
    kinds, crit = values["type"], values["critalt"]
    turbo = isinstance(kinds,list) and kinds[:1] in ([0],[1]) and isinstance(crit,(int,float)) and crit > 0
    tit = []
    if turbo and isinstance(values["itt"],list) and isinstance(n,int) and n > 0:
        tit = [t*1.8+32 for t in values["itt"][:n] if math.isfinite(t)]
    if not tit:
        limits = {k:v for k,v in limits.items() if k != "tit"}
    result = dict(limits=limits, rpm=first("rpm"), map=first("map"), power=100*watts/rated if rated and rated>0 and watts is not None else None,
                egt=cylinder_temps("egt"), cht=cylinder_temps("cht"), oilP=first("oilP"),
                oilT=(oil*1.8+32 if values["oilC"] else oil) if oil is not None and values["oilC"] is not None else None,
                bus=first("bus"), amps=first("amps"), oat=values["oat"],
                flow=flow,
                used=used/kg_per_gal if used is not None and used>=0 else None,
                remaining=gallons, minutes=60*gallons/flow if flow and gallons is not None else None)
    if tit:
        result["tit"] = tit
    if relative.replace("\\", "/") == REP_C210:
        rep_names = {
            "egt": "simcoders/rep/engine_0/egt/egt_f",
            "cht": "simcoders/rep/engine_0/CHTs_f",
            "tit": "simcoders/rep/engine/turbo_0/tit_f",
            "oilT": "simcoders/rep/cockpit2/gauges/indicators/oil_temp_f_0",
            "oilP": "simcoders/rep/cockpit2/gauges/indicators/oil_press_psi_0",
            "rpm": "simcoders/rep/cockpit2/gauges/indicators/engine_0_rpm",
            "flow": "simcoders/rep/indicators/fuel/fuel_flow_0",
        }
        rep_refs = ids("datarefs", rep_names.values())
        for key, name in rep_names.items():
            value = api(f"datarefs/{rep_refs[name]}/value") if name in rep_refs else None
            if key in ("egt", "cht"):
                samples = value if isinstance(value, list) else []
                result[key] = [samples[i] if i < len(samples) and math.isfinite(samples[i]) else None
                               for i in range(6)]
            else:
                sample = value if isinstance(value, (int, float)) and math.isfinite(value) else None
                if key == "tit":
                    result[key] = [sample] if sample is not None else []
                elif key == "flow":
                    result[key] = sample*3600/kg_per_gal if sample is not None and sample >= 0 else None
                else:
                    result[key] = sample
        flow = result["flow"]
        result["minutes"] = 60*gallons/flow if flow and gallons is not None else None
        # T210M POH figure 2-3. Fuel markings converted from lb/hour at 6 lb/US gallon.
        result["limits"] = {
            "oilP": dict(redLow=10, greenLow=30, greenHigh=60, redHigh=100),
            "oilT": dict(greenLow=100, greenHigh=240, redHigh=240),
            "cht": dict(greenLow=200, greenHigh=460, redHigh=460),
            "map": dict(greenLow=15, greenHigh=30, yellowHigh=35, redHigh=36.5),
            "rpm": dict(greenLow=2200, greenHigh=2500, yellowHigh=2600, redHigh=2700),
            "flow": dict(greenLow=6, greenHigh=20, whiteLow=20, whiteHigh=27, redHigh=31),
        }
    return result


@lru_cache(maxsize=16)
def engine_profile(path, modified):
    # Plane Maker > Systems > Limits: numeric redlines and separately enabled yellow arcs.
    fields = {}
    prefixes = ("P acf/_red_", "P acf/_green_", "P acf/_yel_", "P acf/_RSC_redline_ENGN ",
                "P _engn/0/_RSC_redline_ENGN ", "P acf/_num_cylinders ", "P acf/_FF_is_lbsph ",
                "P acf/_CHT_is_C ", "P acf/_EGT_is_C ", "P acf/_ITT_is_C ", "P acf/_oilT_is_C ", "P acf/_pwr_is_pcnt ",
                "P acf/_power_max_limit ")
    with path.open(errors="replace") as f:
        for line in f:
            if line.startswith(prefixes):
                _, key, value = line.split(maxsplit=2)
                try:
                    number = float(value)
                except ValueError:
                    continue
                if math.isfinite(number):
                    fields[key] = number
    count = int(fields.get("acf/_num_cylinders", 0))
    limits = {}
    rpm = fields.get("_engn/0/_RSC_redline_ENGN") or fields.get("acf/_RSC_redline_ENGN")
    if rpm and rpm > 0:
        limits["rpm"] = {"redHigh": rpm}
    for key, source in (("egt","EGT"),("cht","CHT"),("tit","ITT"),("oilT","oilT"),("oilP","oilP"),
                        ("map","MP"),("flow","FF"),("amps","bat_amp"),("power","pwr")):
        scale, offset = 1, 0
        if key in ("egt","cht","tit","oilT"):
            is_c = fields.get(f"acf/_{source}_is_C")
            if is_c not in (0,1):
                continue
            if is_c:
                scale, offset = 1.8, 32
        if key == "power" and fields.get("acf/_pwr_is_pcnt") != 1:
            continue
        if key == "flow":
            mass_flow = fields.get("acf/_FF_is_lbsph")
            if mass_flow not in (0,1):
                continue
            if mass_flow:
                scale = 1/6
        band = {}
        for side, name in (("lo","Low"),("hi","High")):
            red = fields.get(f"acf/_red_{side}_{source}")
            if red is None or red == 0:
                continue
            band["red"+name] = round(red*scale+offset,4)
            green = fields.get(f"acf/_green_{side}_{source}")
            if fields.get(f"acf/_yel_{side}_{source}") == 1 and green is not None:
                if (side == "lo" and red < green) or (side == "hi" and red > green):
                    band["yellow"+name] = round(green*scale+offset,4)
        if band:
            limits[key] = band
    return count if 1<=count<=12 else 0, limits, fields.get("acf/_power_max_limit")
