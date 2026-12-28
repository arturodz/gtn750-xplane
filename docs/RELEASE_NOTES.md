**New in v1.0.1**

Bug fixes after a review of the whole panel:

- Weather: a low ceiling with thunderstorm clouds (such as BKN008CB) no longer shows as VFR, and a ceiling of exactly 3,000 ft or 5 SM shows as MVFR.
- An approach that is missing from the navigation data no longer turns the whole GTN to "X-Plane offline".
- Distance, time and fuel to the destination keep showing en route with a SID, STAR or approach loaded.
- A Direct-To ends once you pass its waypoint or start a new flight.
- Flight Timers: time in the air and departure time are right whichever page was open.
- Waypoint Info no longer keeps asking for data when nothing of that type is nearby.
- VCALC: "Approaching target altitude" comes only on the way down, and with an approach loaded the default target is the runway, not the end of the missed approach.
- Direct-To with a course works when OBS is already on.
- Procedures show altitude limits given as flight levels (FL180).
- G5: the altitude reads correctly below sea level, and the last messages in Spanish are now in English.
- Cessna T210: pressing IAS before starting the climb or descent also arms altitude capture. With SimCoders REP, the 2 engines page and Fuel Planning use REP's fuel flow and engine readings, like the 1 engine page.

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
