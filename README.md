# Garmin GTN 750, GFC 500 and G5 style panel for X-Plane 12

A web panel for instrument practice at home: a GTN 750-style navigator on an iPad with a GFC 500-style autopilot controller and an engine monitor beside it, and two G5-style flight instruments on an iPhone. X-Plane 12 flies the airplane; the panel reads and controls it live through a small Python bridge.

Overview with screenshots: https://arturodiaz.com/gtn750/

**Unofficial.** A personal training aid for home simulator use, built for my own IFR training. It is not affiliated with, endorsed by or derived from the software of Garmin Ltd. or J.P. Instruments. GTN, GFC and G5 are Garmin trademarks and EDM is a J.P. Instruments trademark. Not for real-world navigation.

## What you need

- A Mac running **X-Plane 12** (12.1 or later, for its built-in web API) with the Laminar **Cessna 172 SP G1000** or the compatible **Cessna T210L** from the local 210_model project. Both use the built-in GPS and autopilot.
- The **FlyWithLua** plugin for X-Plane 12.
- **Python 3.10+**. No packages to install.
- An **iPad** for the GTN, autopilot and engine monitor, and optionally an **iPhone** for the two G5s, on the same Wi-Fi as the Mac. Any modern browser works, including one on the Mac itself.
- Optional: current navigation data in X-Plane (for example a Navigraph subscription installed with their FMS Data Manager). Without it you get the older cycle that ships with X-Plane.

## Install

1. Get the code:
   ```sh
   git clone https://github.com/arturodz/gtn750-xplane.git
   cd gtn750-xplane
   ```
2. Install the X-Plane side. From the repository folder, with your X-Plane folder in place of `~/X-Plane 12` if it is elsewhere:
   ```sh
   cp GTNTraining.lua ~/"X-Plane 12/Resources/plugins/FlyWithLua/Scripts/"
   mkdir -p ~/"X-Plane 12/Output/GTNTraining"
   ```
3. Nothing else to set up in X-Plane: its built-in web API is on by default and listens on port 8086 on the Mac only. If you turned it off, turn it back on in X-Plane's Network settings.

## Run

1. Start X-Plane and load a flight in the **Cessna 172 SP G1000** or **Cessna T210L**. If X-Plane was already running when you copied the script, reload FlyWithLua's scripts from its menu.
2. Start the bridge:
   ```sh
   python3 server.py
   ```
   If X-Plane is not in `~/X-Plane 12`, pass its folder: `python3 server.py "/path/to/X-Plane 12"`.
3. On the iPad open `http://<your-mac>.local:8750/` and on the iPhone `http://<your-mac>.local:8750/g5`. `<your-mac>` is the Mac's name under System Settings → General → Sharing → Local hostname. The Mac's IP address works too.
4. For a full screen without Safari's tabs: Share → **Add to Home Screen**, then open the panel from that icon.

Any device on your local network can control the simulator. To require a key instead, start with `python3 server.py --require-key`, open `http://127.0.0.1:8750/pair` on the Mac, and open the address it shows on each device.

The bezel and screen keep the unit's native 600 × 708 pixels and scale as a whole. Landscape puts the autopilot and engine monitor in a column beside the GTN; portrait puts them underneath.

## Using it

### GTN 750

- **Home** opens the pages: Map, Terrain, Flight Plan, PROC, Nearest, Waypoint Info, Utilities, System. The bezel **HOME** key returns here (hold it for the map) and **Direct-To** opens Direct-To from anywhere.
- **Map**: tap the north arrow for Track Up / North Up, **In/Out** to change range, the four corner fields to choose their data, and the leg strip to open the flight plan. **CDI** switches GPS / VLOC and **OBS** toggles OBS (or unsuspends).
- **Flight Plan**: tap a row for Waypoint Options (activate leg, insert before/after, move, along-track offset, load airway, hold at waypoint, Direct-To, remove). Origin, Destination and Add Waypoint are under the list.
- **PROC**: Departure, Arrival and Approach. Choose the airport, procedure, runway and transition from the list pages, check the sequence and the preview map, then **Load** (or **Load Approach & Activate**). Activate Vectors To Final and Activate Missed Approach are on the PROC page.
- **Direct-To**: pick the waypoint with the keypad, from the flight plan (FPL) or from the nearest airports (NRST APT), optionally set a **Course To**, then **Activate**. **Hold** opens Hold at Waypoint: course, inbound/outbound, turn direction and leg time, then **Load Hold**. A pilot-defined hold is flown as a racetrack of waypoints in the flight plan and shows as one "Hold at …" row; remove it from that row's options.
- **Nearest** lists airports, intersections, VORs and NDBs. Tapping one opens its **Waypoint Info** page (info, preview, procedures, runways, frequencies). Press Direct-To there to go to it.
- **COM / NAV**: tap the active frequency to swap it with standby. Tap the standby frequency to tune: type digits only (2-1-5 gives 121.500), **Enter** sets standby, **XFER** sets it and makes it active, **Find** lists recent, nearest, flight plan and saved frequencies.
- **XPDR**: tap the code to enter a squawk or change mode. **Audio Panel** and **Intercom** open their pages from the top strip.

### GFC 500

Tap a mode key to engage it; armed and active modes are lit. Drag the **HDG** and **ALT SEL** knobs to turn them (the airplane follows while you drag), tap a knob for a keypad, hold it to sync to the current heading or altitude. Drag the wheel toward UP or DN to change the VS or IAS reference.

### Engine monitor

RPM and manifold pressure dials, EGT and CHT bars per cylinder with the CHT limit, oil and fuel flow gauges, and fuel used, remaining and endurance. Tap a cylinder to select it. Limits come from the aircraft loaded in X-Plane. A TIT column appears on turbocharged engines.

### G5s (iPhone)

Attitude on one, HSI on the other. Turn a knob by dragging on it; tap it for the menu (heading, course, altitude, baro). On the HSI, **CTR** centres the needle, and holding the knob syncs the heading bug.

## Navigation data

The panel reads the same data X-Plane uses: `Custom Data` in the X-Plane folder if you have installed a cycle there, otherwise X-Plane's default data. After installing a new cycle, restart X-Plane; the bridge picks it up on its own.

## Troubleshooting

- **"X-Plane offline" or dashes everywhere**: no flight is loaded, or X-Plane's web API is off. Load a flight, and check X-Plane's Network settings.
- **Loading a procedure or flight plan change fails**: select the compatible T210L or Laminar C172 G1000, or `GTNTraining.lua` is not loaded (check FlyWithLua's menu, and that `Output/GTNTraining` exists).
- **The iPad cannot open the page**: confirm both devices are on the same Wi-Fi and try the Mac's IP address instead of the `.local` name. macOS may ask to allow Python to accept incoming connections.
- **Keys do nothing and a "read only" banner shows**: the bridge was started with `--require-key`; pair the device as described above.

## Development

`server.py` serves the pages and talks to X-Plane's web API (port 8086) and UDP data output (port 49000). `GTNTraining.lua` edits the GPS flight plan from inside the simulator. Front-end code is plain JavaScript and CSS with no build step.

Tests run against the local bridge and never write to the simulator:

```sh
python3 test_navigation.py
NODE_PATH=<folder with playwright-core> node test_panel.cjs
NODE_PATH=<folder with playwright-core> node automation/test_navigation_touch.cjs
NODE_PATH=<folder with playwright-core> node automation/test_g5.cjs
```

`automation/test_approach_touch.cjs` is different: it loads an approach into the running simulator on purpose.

Working notes from the build are in [docs/NOTES.md](docs/NOTES.md).

## Limits

The supported aircraft are the Laminar C172 G1000 and the locally built Cessna T210L. Traffic, weather, charts, obstacles and terrain alerting are not simulated. Pilot-defined holds are approximated with waypoints, and curved (RF) legs are drawn but were not flight-tested.
