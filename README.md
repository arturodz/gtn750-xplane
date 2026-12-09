# Garmin GTN 750, GFC 500 and G5 style panels for X-Plane 12, on Windows and macOS

A web panel for instrument practice at home: a GTN 750-style navigator on a tablet with a GFC 500-style autopilot controller beside it, two G5-style flight instruments on a phone, and radio stack and engine monitor pages. X-Plane 12 flies the airplane; a native X-Plane plugin serves the panel and reads and controls the airplane live.

> By [Arturo Díaz](https://github.com/arturodz), who wrote the panel for a Mac with an iPad and an iPhone, and [Vespertulo](https://github.com/Vespertulo), who added the native X-Plane plugin for Windows and macOS, support for any aircraft with an X-Plane GPS, the radio stack and engine pages, and the Android tablet and phone setup. Released under the [MIT License](LICENSE).

**Unofficial.** A personal training aid for home simulator use, built for my own IFR training. It is not affiliated with, endorsed by or derived from the software of Garmin Ltd. or J.P. Instruments. GTN, GFC and G5 are Garmin trademarks and EDM is a J.P. Instruments trademark. Not for real-world navigation.

## Screenshots

![GTN 750 map with the GFC 500 beside it on a landscape tablet](docs/screenshots/gtn-tablet-landscape.webp)

| GTN 750, portrait tablet | G5s, phone | Radio stack, portrait tablet |
|---|---|---|
| <img src="docs/screenshots/gtn-tablet-portrait.webp" alt="GTN 750 with the GFC 500 underneath, portrait tablet" width="260"> | <img src="docs/screenshots/g5-phone.webp" alt="G5 attitude and HSI on a phone" width="160"> | <img src="docs/screenshots/radios-tablet-portrait.webp" alt="Radio stack on a portrait tablet, top to bottom: audio panel, COM 1 / NAV 1 and COM 2 / NAV 2 with their keypad knobs, DME, transponder in ALT, and ADF" width="260"> |

GTN pages added since v0.1.0, from the left: Home (only Services is still grayed out), Traffic, Weather (precipitation with METAR flags), the METAR list, Nearest Airspace, Flight Timers and Fuel Planning.

| Home | Traffic | Weather | METARs |
|---|---|---|---|
| <img src="docs/screenshots/gtn-home.webp" alt="GTN Home page: Map, Traffic, Terrain, Weather, Charts, Flight Plan, PROC, Nearest, Waypoint Info, Utilities and System, with only Services grayed out" width="200"> | <img src="docs/screenshots/gtn-traffic.webp" alt="Traffic page: a traffic advisory 300 ft above and descending inside the 2 NM ring with the yellow TRAFFIC box, and other traffic 800 ft below" width="200"> | <img src="docs/screenshots/gtn-weather.webp" alt="Weather page: a squall line of heavy and extreme precipitation north of David and light rain over the airport, with METAR flags" width="200"> | <img src="docs/screenshots/gtn-metars.webp" alt="METAR List: MPDA and MRGF MVFR, MPBO, MRPM and MPCH VFR, each with its raw METAR and distance" width="200"> |

| Nearest Airspace | Flight Timers | Fuel Planning |
|---|---|---|
| <img src="docs/screenshots/gtn-airspace.webp" alt="Nearest Airspace: inside a TMA, above a CTR, and restricted, Class E and danger areas further away, with ceiling, floor and distance" width="200"> | <img src="docs/screenshots/gtn-flight-timers.webp" alt="Flight Timers: generic timer, flight timer and departure time 14:30Z" width="200"> | <img src="docs/screenshots/gtn-fuel-planning.webp" alt="Fuel Planning from sensor data: 44.1 gal on board, 12.6 gph, 110 kt, range 386 NM, endurance 3:30" width="200"> |

![Single-engine monitor on a landscape tablet: MAP and RPM dials, EGT and CHT bars for four cylinders with cylinder 4 the hottest, oil pressure, oil temperature and fuel flow gauges, bus, battery, fuel used, remaining and endurance, and the units key showing °F · GAL](docs/screenshots/single-engine-tablet-landscape.webp)

![2 engines page for a turbocharged twin: MAP, RPM, fuel flow, fuel and oil pressure, oil temperature, CHT, EGT and TIT with a left and a right bar each, the six cylinders of each engine, four fuel tanks, electrics and the units key](docs/screenshots/engines-tablet-landscape.webp)

Taken with the plugin's test server, which stands in for X-Plane: a C172 near David, Panama, for the GTN, G5s, radios and single-engine monitor, and a sample turbocharged six-cylinder twin for the 2 engines page. The test server holds the airplane still with a sample ground speed of 110 kt, so the GTN shows ground speed but the G5's airspeed and altitude read zero, the map has no flight plan and the transponder on the radio page reports flight level 000. The traffic, weather, METARs and airspaces are made-up samples from the test server (the airspaces are labelled TEST), not real data. The test server does not fly the autopilot, so for the GTN pictures the GFC 500 was given a sample state (AP and FD on, HDG 270° and VS +500 fpm active, ALT armed at 5000 ft) to show its lamps. The engine numbers are the test server's sample values, not a recording of a real flight; on the twin the right engine's number 3 cylinder is deliberately hot, to show a CHT in the caution range.

## Quick start

1. Install the plugin: download the Windows or macOS zip (see [Install the plugin](#install-the-plugin)), then copy its `GTN750` folder into X-Plane 12's `Resources/plugins` folder.
2. Start X-Plane and load a flight.
3. Open **Plugins → GTN 750 Panel → Show tablet addresses** and open the GTN address, such as `http://192.168.1.20:8750/`, in the tablet's browser, on the same Wi-Fi as the computer.
4. Tap the **panel key** (bottom of the GTN's right bezel, just above the full-screen key; bottom-left corner on the other pages) to switch between the G5s, the GTN 750, the Radios, **1 engine** and **2 engines**.

## What you need

- A **Windows** PC or a **Mac** (Apple silicon or Intel) running **X-Plane 12.1 or later**. Any aircraft whose GPS X-Plane runs itself works: the default G1000 aircraft, the steam-gauge ones with a GNS 430/530, and FMS aircraft. Add-ons with their own avionics (a third-party GTN or G1000) may not take the flight plan. The Laminar Cessna 172 SP G1000 is the most tested.
- A **tablet** for the GTN and autopilot (and the engine pages), and optionally a phone for the two G5s, on the same Wi-Fi as the computer. Chrome on Android and Safari on iPad and iPhone work; so does any modern browser, including one on the computer itself.
- Optional: current navigation data in X-Plane (for example a Navigraph subscription installed with their FMS Data Manager). Without it you get the older cycle that ships with X-Plane.

## Install the plugin

`GTN750.xpl` is a regular X-Plane plugin that serves the panel itself. It needs nothing else: no Python, no FlyWithLua.

1. Close X-Plane.
2. Download the plugin, either way:
   - **Release:** **GTN750-plugin-windows-v&lt;version&gt;.zip** (Windows) or **GTN750-plugin-macos-v&lt;version&gt;.zip** (Mac) from the [Releases page](https://github.com/arturodz/gtn750-xplane/releases).
   - **Latest build:** open the newest successful run of the [X-Plane plugin workflow](https://github.com/arturodz/gtn750-xplane/actions/workflows/plugin.yml) and download **GTN750-plugin-windows** or **GTN750-plugin-macos** under Artifacts at the bottom. You need to be signed in to GitHub, and each build is kept for 90 days.
3. Unzip it and copy the **`GTN750`** folder into X-Plane 12's plugins folder. You should end up with `X-Plane 12\Resources\plugins\GTN750\win_x64\GTN750.xpl` on Windows, or `X-Plane 12/Resources/plugins/GTN750/mac_x64/GTN750.xpl` on a Mac (one file for Apple silicon and Intel).
4. **Mac only:** the plugin is not signed by Apple, so macOS may refuse to load a copy downloaded from the internet. If X-Plane's `Log.txt` shows no `GTN750` lines, open Terminal and run `xattr -dr com.apple.quarantine "<path to X-Plane 12>/Resources/plugins/GTN750"`, then start X-Plane again.

### Updates with SkunkCrafts Updater

From the first release after v0.1.0, the `GTN750` folder includes a `skunkcrafts_updater.cfg`, so [SkunkCrafts Updater](https://updater.skunkcrafts.com/) finds it in `Resources/plugins` and offers each new release (Windows and macOS each get their own build). Install once from a release zip as above, then check for updates in SkunkCrafts Updater with X-Plane closed. Your `settings.txt` and paired devices are kept. If you installed v0.1.0, install a newer zip once by hand to get the file.

## Run

1. Start X-Plane and load a flight in any aircraft whose GPS X-Plane runs (the **Cessna 172 SP G1000** is the most tested).
2. Open **Plugins → GTN 750 Panel → Show tablet addresses**. It lists the GTN 750, G5s, Radios, 1 engine and 2 engines addresses, such as `http://192.168.1.20:8750/`.
3. Open the GTN address in Chrome on the Android tablet, and the G5s address on the phone. A second tablet or phone can stay on the 1 engine address (or 2 engines on a twin). If Windows asks whether X-Plane may use the network, allow **private networks**; on a Mac, allow incoming connections for X-Plane if macOS asks.
4. For a full screen, tap the full-screen key at the bottom of the GTN bezel (bottom right on the G5 page); tap it again to leave. Or in Chrome open the ⋮ menu → **Add to Home screen** and open the panel from that icon, which starts it full screen every time.

Any device on your local network can control the simulator, so use the default on a home network you trust; on shared or public Wi-Fi, require a key. The plugin only answers when it is opened by the PC's IP address or network name, and it ignores button presses sent by other websites. To require a key, copy `settings-example.txt` in the `GTN750` folder to `settings.txt` and set `require_key=1` (the port can be changed there too). Then open `http://localhost:8750/pair` in a browser on the PC and open the address it shows on each device. X-Plane's `Log.txt` has the plugin's messages, on lines starting with `GTN750`.

The bezel and screen keep the unit's native 600 × 708 pixels and scale as a whole. Landscape puts the autopilot beside the GTN; portrait puts it underneath. The engine monitor has its own page.

**Switching panels.** Each page has a small panel key: on the GTN it is at the bottom of the right bezel, just above the full-screen key; on the G5, Radios, 1 engine and 2 engines pages it is in the bottom-left corner. Tap it and pick **G5**, **GTN 750**, **Radios**, **1 engine** or **2 engines**; the page you are on is outlined in blue, and a tap outside the menu closes it.

<img src="docs/screenshots/panel-switcher.webp" alt="Panel menu open over the 1 engine page: G5, GTN 750, Radios, 1 engine and 2 engines, with 1 engine outlined" width="480">

If the page was in full screen, the next page shows "Tap to return to full screen", because browsers leave full screen when the page changes; one tap turns it back on. From a Home Screen icon the panel stays full screen with no extra tap.

## Using it

### GTN 750

- **Home** opens the pages: Map, Traffic, Terrain, Weather, Charts, Flight Plan, PROC, Nearest, Waypoint Info, Utilities, System. Only Services is grayed out. The bezel **HOME** key returns here (hold it for the map) and **Direct-To** opens Direct-To from anywhere.
- **Map**: tap the north arrow for Track Up / North Up, **In/Out** to change range, the four corner fields to choose their data, and the leg strip to open the flight plan. **CDI** switches GPS / VLOC and **OBS** toggles OBS (or unsuspends).
- **Traffic** shows the aircraft around you that X-Plane puts in its TCAS table: X-Plane's own AI traffic, and online or multiplayer traffic from plugins that feed TCAS (for example LiveTraffic or xPilot). Heading up, with range rings (**In/Out**: 2, 6, 12, 24 or 40 NM). A hollow diamond is other traffic, a filled diamond is proximate traffic (within 6 NM and 1,200 ft), and a yellow circle is a traffic advisory (within 800 ft and closer than about half a mile, or closing on you within 30 seconds), with a yellow **TRAFFIC** box. The number is the height difference in hundreds of feet (+03 is 300 ft above you) and the arrow shows a climb or descent of 500 fpm or more. **Altitude Filter** switches between Normal (±2,700 ft), Above, Below and Unrestricted. The same symbols show on the Map; Map **Menu** turns them on or off. It is a display only: there are no aural alerts or resolution advisories.
- **Weather** draws the weather of X-Plane 12 around you, sampled up to 100 NM away (it refreshes every minute, or after 15 NM). **Menu** switches between Precipitation (rain intensity, green to magenta) and Cloud Tops, turns the METAR flags on or off and sets the orientation; **Legend** shows the colour key and **In/Out** the range (5 to 100 NM). The flags are coloured by flight category (VFR, MVFR, IFR, LIFR). **METARs** lists the nearest airports' METARs with their category; tap one for the decoded report. With real weather on in X-Plane they are X-Plane's downloaded METARs; otherwise the plugin writes a METAR-style report from the simulator's own weather at that airport. Map **Menu** > **Precipitation** puts the rain on the Map too (off by default). It is a picture of the simulator's weather, not a datalink: X-Plane's weather may look smoother than real radar.
- **Flight Plan**: tap a row for Waypoint Options (activate leg, insert before/after, move, along-track offset, load airway, hold at waypoint, Direct-To, remove). Origin, Destination and Add Waypoint are under the list.
- **PROC**: Departure, Arrival and Approach. Choose the airport, procedure, runway and transition from the list pages, check the sequence and the preview map, then **Load** (or **Load Approach & Activate**). Activate Vectors To Final and Activate Missed Approach are on the PROC page.
- **Direct-To**: pick the waypoint with the keypad, from the flight plan (FPL) or from the nearest airports (NRST APT), optionally set a **Course To**, then **Activate**. **Hold** opens Hold at Waypoint: course, inbound/outbound, turn direction and leg time, then **Load Hold**. A pilot-defined hold is flown as a racetrack of waypoints in the flight plan and shows as one "Hold at …" row; remove it from that row's options.
- **Nearest** lists airports, intersections, VORs and NDBs. Tapping one opens its **Waypoint Info** page (info, preview, procedures, runways, frequencies). Press Direct-To there to go to it.
- **Nearest > Airspace** lists the airspaces within 100 NM: name, class, ceiling over floor, and distance with an arrow to the nearest edge. The status column warns as the unit does, in yellow: **Inside**, **Ahead N min** (your track enters it within 10 minutes), **Within 2 NM** or **Near & Ahead**, plus **Above** / **Below** when only your altitude keeps you out (200 ft margin). Alerts come first, then the rest by distance. The airspaces come from the OpenAir files of your X-Plane: X-Plane 12 includes the US ones (`Resources/default data/airspaces/usa.txt`). For other countries, put OpenAir `.txt` files in `X-Plane 12/Custom Data/Airspaces` (a file with the same name there replaces X-Plane's); they are picked up within 10 seconds. Without such files, outside the US the list stays empty.
- **Utilities** has **VCALC**, **Flight Timers** and **Fuel Planning** (plus DALT / TAS / Winds). VCALC plans a descent to a target altitude (MSL, or above the field for an airport) at a waypoint of the X-Plane flight plan, or an offset before or after it, at the vertical speed you choose: it shows the time to the top of descent, the vertical speed required and the distance along the route, and gives the Approaching Top of Descent and Approaching Target Altitude messages. Flight Timers: a generic timer that counts up, or down from a time you type; the flight timer (from takeoff, **In Air**, or from when the flight was loaded, **Power On**); and the departure time in UTC. Fuel Planning: fuel on board, fuel flow and ground speed from X-Plane (**Use Sensor Data**; turn it off to type your own), and for the leg to the destination or the active waypoint the fuel required, fuel after the leg and reserve, plus range, efficiency and endurance. It uses the same US gallons or litres as the engine pages.
- **COM / NAV**: tap the active frequency to swap it with standby. Tap the standby frequency to tune: type digits only (2-1-5 gives 121.500), **Enter** sets standby, **XFER** sets it and makes it active, **Find** lists recent, nearest, flight plan and saved frequencies.
- **XPDR**: tap the code to enter a squawk or change mode. **Audio Panel** and **Intercom** open their pages from the top strip.
- **Grayed-out keys** are functions of the real unit that this panel does not have (Services, the other Utilities, some Nearest and Waypoint Info pages, some Audio Panel keys, MSG). They are dimmed with a dashed frame, and a tap says "… is not available in this panel." instead of doing nothing.

### GFC 500

Tap a mode key to engage it. Each mode key has a lamp like the radio stack: green when the mode is active, white (with ARM under the name) when it is armed, dark when off. TO/GA, the knobs and the pitch wheel are momentary and have no lamp. Drag the **HDG** and **ALT SEL** knobs to turn them (the airplane follows while you drag), tap a knob for a keypad, hold it to sync to the current heading or altitude. Drag the wheel toward UP or DN to change the VS or IAS reference; in VS or IAS mode the target shows in cyan under the wheel, like the heading and altitude under their knobs.

### 1 engine (`/single-engine`)

The engine monitor for a single, on a page of its own (it used to sit beside the GTN), at `http://<PC address>:8750/single-engine` or from the panel key. It shows one engine: manifold pressure (MAP) and RPM dials, EGT and CHT bars per cylinder with the CHT limit, oil and fuel flow gauges, and fuel used, remaining and endurance. Tap a cylinder to select it. The units key at the bottom right switches between °F and °C, and between US gallons and litres. Limits come from the aircraft loaded in X-Plane. A TIT column appears on turbocharged engines. For a twin, use the [2 engines page](#2-engines-engines), which shows both engines side by side. The page fills a phone or tablet in either orientation without scrolling.

### G5s (phone)

Attitude on one, HSI on the other; each bezel is labelled ATTITUDE or HSI. Turn a knob by dragging on it; tap it for the menu (heading, course, altitude, baro). On the HSI, **CTR** centres the needle, and holding the knob syncs the heading bug.

### Radio stack (`/avionics`)

An original, generic radio stack for X-Plane's standard radios, whichever aircraft is loaded. On a landscape tablet the audio panel and the two COM/NAV radios are on the left, each with its COM knob on the left and NAV knob on the right; the DME, transponder and ADF are on the right, in that order. A green lamp on a key shows that it is on or selected.

- **Audio panel**: COM 1 MIC / COM 2 MIC choose the transmitter; COM 1, COM 2, NAV 1, NAV 2, ADF, DME and MKR toggle what you hear. The O, M and I lamps light over marker beacons.
- **COM / NAV**: tap a knob (or the standby frequency) to open a keypad. Type the digits without the dot (1 2 1 5 for 121.500, 1 1 3 9 for 113.90), then **Set STBY** for the standby or **Set ACTIVE** to tune it straight in. The keypad refuses frequencies outside the band (COM 118.000–136.990 in 25 or 8.33 kHz steps, NAV 108.00–117.95). With a mouse, the wheel over a knob steps kHz, Shift+wheel MHz. **⇄** swaps active and standby. Under NAV active is the station identifier when one is received.
- **Transponder**: OFF / SBY / ON / ALT (SBY, ON and ALT light green when selected), four digit keys for the code (CLR deletes a digit), VFR for 1200 and IDENT. In ALT the window shows the pressure altitude being reported.
- **DME**: N1 / N2 picks the receiver and FREQ / GS/T picks what the window shows next to the distance (the NAV frequency, or ground speed and minutes to the station).
- **ADF**: ON/OFF, ADF (antenna or ADF mode; both light green when on), BFO, FRQ ⇄ to swap, FLT/ET for the flight and elapsed timers and SET/RST to restart the elapsed timer. Tap the knob or the standby for the keypad (100–1799 kHz), then **Set STBY** or **Set ACTIVE**.

Tap the status line at the bottom for these hints on the tablet.

### 2 engines (`/engines`)

An original, generic engine panel for piston singles and twins (it was made with the Baron 58 and the Navajo Chieftain in mind). It is read only, fits a phone or tablet in either orientation without scrolling, and opens at `http://<PC address>:8750/engines` or from the panel key.

- One card per reading: **MAP**, **RPM**, **FF** (GPH or L/H), **FUEL P** (when the aircraft has it), **OIL P**, **OIL T**, **CHT** (hottest cylinder), **EGT** (hottest cylinder) and **TIT** on turbocharged engines. Each card has one bar per engine: **L** and **R** on a twin, numbered on three or more, a single bar on a single.
- The coloured strip beside each bar shows the aircraft's limits from Plane Maker (green, yellow, red). A reading turns yellow in a caution range and red past a limit. Low limits (oil pressure) are ignored while that engine is stopped.
- **Cylinders**: one block per engine. The cyan column and upper number are each cylinder's EGT, the white mark and lower number its CHT; the hottest CHT is highlighted.
- **Fuel**: every tank by side (L/R, IN/OUT when a side has two), remaining, used, total flow and endurance at the current flow, in US gallons (6 lb/gal) or litres.
- **Elec**: bus volts, each generator's amps and the outside air temperature.

Temperatures show in °F or °C and fuel in US gallons or litres: tap the units key at the bottom right (left of full screen) to choose. The choice is saved on the tablet and applies to the 1 engine page too.

Tap the status line at the bottom for a summary of what was detected (for example "2 engines, 6 cylinders each, turbocharged"). Everything comes from X-Plane's standard engine datarefs, so add-ons that draw their own gauges from custom datarefs can differ from their cockpit.

## Navigation data

The panel reads the same data X-Plane uses: `Custom Data` in the X-Plane folder if you have installed a cycle there, otherwise X-Plane's default data. After installing a new cycle, restart X-Plane; the plugin picks it up on its own.

## Troubleshooting

- **The tablet cannot open the page**: check that the tablet and the PC are on the same Wi-Fi, and that you typed the PC's current IP address (it can change after a restart; the plugin's Show tablet addresses window always shows the current one). Type `http://` in front, since Chrome may otherwise search for it.
- **The page works on the PC but not on the tablet**: Windows Firewall is blocking the panel. Open Windows Security → Firewall & network protection → Allow an app through firewall, and tick **Private** for **X-Plane**. Also check that Windows treats your Wi-Fi as a **Private** network (Settings → Network & internet → Wi-Fi → your network).
- **No "GTN 750 Panel" in X-Plane's Plugins menu**: check the folder layout (`Resources\plugins\GTN750\win_x64\GTN750.xpl` on Windows, `Resources/plugins/GTN750/mac_x64/GTN750.xpl` on a Mac, with the `web` folder next to it) and that X-Plane is 12.1 or later. On a Mac, see the quarantine step under Install the plugin. Look for `GTN750` lines in X-Plane's `Log.txt`.
- **The plugin window says "Port 8750 is busy"**: another program uses port 8750. Close it, or set another `port=` in `settings.txt`, then reload plugins or restart X-Plane.
- **Chrome's address bar stays on screen**: tap the full-screen key on the panel, or add the panel to the home screen (⋮ → Add to Home screen) and open it from that icon. If the bars come back after switching panels, tap "Tap to return to full screen".
- **"X-Plane offline" or dashes everywhere**: no flight is loaded.
- **Loading a procedure or flight plan change fails**: the aircraft has no GPS that X-Plane runs (some add-ons replace it with their own).
- **Keys do nothing and a "read only" banner shows**: pairing is on (`require_key=1` in the plugin's `settings.txt`); pair the device as described above.

## Development

`plugin/` is the native plugin (C++): it serves the pages and API, reads and writes datarefs and commands directly, and drives the GPS flight plan through X-Plane's navigation API. Front-end code is plain JavaScript and CSS with no build step. The [X-Plane plugin workflow](.github/workflows/plugin.yml) builds it on Windows and macOS and checks its answers on a small sample database with a stub X-Plane; build and test steps are in [plugin/README.md](plugin/README.md).

Browser tests use [playwright-core](https://playwright.dev) and Chrome. The commands below are for Git Bash; in PowerShell, set `$env:NODE_PATH = "<folder with playwright-core>"` first and drop the `NODE_PATH=` prefix. With X-Plane running the plugin (read only, they never write to the simulator):

```sh
NODE_PATH=<folder with playwright-core> node test_panel.cjs
NODE_PATH=<folder with playwright-core> node automation/test_navigation_touch.cjs
NODE_PATH=<folder with playwright-core> node automation/test_g5.cjs
NODE_PATH=<folder with playwright-core> node automation/test_switcher.cjs
NODE_PATH=<folder with playwright-core> node automation/test_engines.cjs
NODE_PATH=<folder with playwright-core> node automation/test_single_engine.cjs
NODE_PATH=<folder with playwright-core> node automation/test_unavailable.cjs
NODE_PATH=<folder with playwright-core> node automation/test_traffic.cjs
```

`automation/test_weather.cjs`, `automation/test_airspace.cjs` and `automation/test_utilities.cjs` expect the test server's sample weather, airspaces and fuel, so run them against the test server.

`automation/test_avionics.cjs` changes the radios, so it only runs against the plugin's test server (`GTN_TEST_SERVER=1`, see plugin/README.md). `automation/test_approach_touch.cjs` is different: it loads an approach into the running simulator on purpose. To retake the README screenshots, run the [Screenshots workflow](.github/workflows/screenshots.yml) from the Actions tab and copy the WebP files from its **screenshots** artifact into `docs/screenshots`.

To make a release, set the version in `project(GTN750Panel VERSION ...)` in `plugin/CMakeLists.txt`, merge it, then either push a matching tag (for example `git tag v0.1.0 && git push origin v0.1.0`) or run the Release workflow from the Actions tab and type the tag. The [Release workflow](.github/workflows/release.yml) builds the plugin for Windows and macOS and attaches both zips to a draft release; publish the draft on GitHub when it looks right. Publishing it runs the [SkunkCrafts Updater depot workflow](.github/workflows/skunkcrafts.yml), which copies both zips to the `skunkcrafts` branch, where SkunkCrafts Updater downloads them (see [plugin/skunkcrafts_depot.py](plugin/skunkcrafts_depot.py)). Third-party licenses are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), which ships in the plugin zip.

## Limits

The panel works with any aircraft that uses X-Plane's own GPS; it was developed on the Laminar C172 G1000. On other aircraft the G5 shows speed arcs from the aircraft's Plane Maker limits but no Vr/Vx/Vy bugs, and buttons the aircraft lacks (for example VNAV on a GNS 430) report an error instead of acting. Obstacles, terrain alerting and the Services pages are not simulated. Traffic is shown but gives no aural alerts, and weather is a picture of X-Plane 12's own weather, not a real datalink. Nearest Airspace only knows the airspaces in X-Plane's OpenAir files, which cover the US unless you add your own. Traffic, Weather, Nearest Airspace, VCALC, Flight Timers and Fuel Planning were checked against the test server only and have not been flown in X-Plane yet. Pilot-defined holds are approximated with waypoints, and curved (RF) legs are drawn but were not flight-tested.

## License

MIT License, © 2026 Arturo Díaz and Vespertulo; see [LICENSE](LICENSE). All panel artwork is original and drawn from the SVG sources in [art/](art/). Third-party components and their licenses are listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
