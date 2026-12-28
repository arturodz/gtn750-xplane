**New in v1.0.2**

Bug fixes after a second review of the whole panel:

- Weather: the METAR page and the VFR/IFR colors use the current report only, not the forecast some reports add (TEMPO, BECMG).
- 1 engine: the fuel flow bar reaches past the aircraft's limit instead of stopping at 20 gph.
- 1 engine and 2 engines: RPM and manifold pressure turn red above the limit, not at it, so takeoff power no longer shows red.
- Load Airway no longer repeats waypoints that already follow in the flight plan, and adding, moving or removing a waypoint inside an airway no longer leaves the next one tied to that airway.
- Waypoint Info tries again by itself when an airport's data fails to load.
- Radios: the ALT key lights in the transponder's TA and TA/RA modes, and a pressure altitude below 0 ft reads correctly.
- The GTN page works in a browser that blocks site storage; settings then last until the page is closed.
- G5: one missing value from an aircraft no longer blanks the whole display.
- Nearest Airspace: accented names read correctly in more airspace files.

**Not flown in X-Plane yet**

- Traffic, Weather, Nearest Airspace, VCALC, Flight Timers and Fuel Planning, and the Cessna T210 support (including SimCoders REP): checked against a test server only. The fixes above were tested the same way.
- The macOS and Linux builds.

If something doesn't work, please open an issue and attach X-Plane's Log.txt. For home simulator use only, not for real-world navigation.

**Install**

X-Plane 12.1 or later. Unzip the file for your system and copy the GTN750 folder into X-Plane 12/Resources/plugins/, then follow GTN750/README.txt.

- Windows: GTN750-plugin-windows
- macOS (Apple silicon and Intel): GTN750-plugin-macos
- Linux (x86-64): GTN750-plugin-linux

If you installed v0.2.0 or later, SkunkCrafts Updater can update it.
