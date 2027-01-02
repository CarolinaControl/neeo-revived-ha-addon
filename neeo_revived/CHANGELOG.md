# Changelog

## 0.8.81

- Fifth remote, 10.0.1.107, set to the Garage: its top line and About page read "Garage Remote".

## 0.8.80

- Living Room TV screen: Samsung and Denon side by side, and Zone 1 (tap: mute) and Zone 2 (tap: on / off) back at the bottom with their volumes.

## 0.8.79

- Living Room: a source picked while the TV is off (Google TV 1 included) now turns everything on first, the Google TV waking the Samsung over HDMI-CEC, then picks the Denon input; before, it only woke the Denon. POWER goes by the TV itself: with only the Denon awake it turns the rest on instead of everything off.

## 0.8.78

- Kevin's Room: a Closet light (the closet's Hue can) on the Lights screen, with its own dimmer; All lights off no longer switches the closet's wall switch off (it powers that Hue bulb).
- Living Room TV screen: the sources first (Google TV 1 and Wall Plate 3 added; Google TV 1 picks the Denon's Google TV input and leaves the matrix alone, the rest route the matrix and pick the Denon's matrix input), then Picture mode and Sound mode (Zone 1 and Zone 2 now inside it), then the Samsung's and the Denon's own screens (option `subs`). Each lists every input its device has. On those, the arrows, OK, BACK and MENU work that device: the Samsung's remote keys, or the Denon's on-screen menu (with Setup menu, Option and Info buttons).

## 0.8.77

- Living Room TV: turned on through the Google TV (HDMI-CEC) instead of the Samsung's own turn_on, which at times turned it back off (option `wakeBy`). If the Google TV is already awake it gets HOME; if the TV is still off 25 s later, the Samsung's own turn_on is sent once.

## 0.8.76

- Apps > Servers: Home Assistant (CPU, memory, disk, CPU temperature, load, uptime), the Synology (CPU, memory, volume, temperature, network, drives, cache SSDs), the UniFi NVR (CPU, memory, temperature, storage, recording time, drives, uptime) and the server closets (temperature, humidity, battery; hot, warm and damp marked). The server closets left Humidity.
- Apps / Settings: Settings is a gear at the top right of the Apps screen instead of a row (Rooms has none).

## 0.8.75

- Firmware: kc1 and kc2 both report 0.53.8, so a remote installed from kc1 to kc2 by hand kept showing "kc2 ready". A start offered kc2 that is not followed by a new app download within 3 minutes now records kc2 (then kc3 can install itself).

## 0.8.74

- Light theme: the remote's own top bar (Wi-Fi, battery) stays on a dark strip, so its white icons show.
- Sensors: the kitchen's Aqara presence sensor in Occupancy (Kitchen room) and Humidity.

## 0.8.73

- Zone 2 screen for the Denon: open it from Zone 2 on the Living Room sound mode screen or the Kitchen TV sound output screen. It has On / Off, Mute, Volume, the zone's sources ("Source" shows as Same as Zone 1) and a Sound mode list. VOL and MUTE on the remote drive zone 2 there.
- Zone amp speakers: Backyard and Garage speakers under Garage, Speakers (in place of the Music placeholder) under Rooftop. Each has On / Off, Mute, Volume, the source for both zones, and each zone on its own. VOL and MUTE drive those speakers there.

## 0.8.72 (2026-12-27)

- The car screen is called CyberTruck again on the remote (the README's screenshots show it as Model S).

## 0.8.71 (2026-12-27)

- Apps / Settings: Tesla has a car icon, and its screen is called Model S; Music is called Music Assistant.

## 0.8.70 (2026-12-27)

- README: Apps / Settings, Music, Sensors, Tesla and Settings sections with new screenshots, the patched firmware
  builds (kc1, kc2, kc3) and the install on the dock, the new options, and the MIT license.
- Checker: drawn stand-in album covers for the preview.

## 0.8.69 (2026-12-27)

- Apps > Tesla (above Settings), for the CyberTruck: the battery in big numbers with the charge (power, full at,
  limit) and a bar; locked / sentry / inside and outside temperature / home; what is open; nine controls (lock, climate,
  sentry, frunk, tonneau, charge port, flash, honk, vent windows). Unlock, frunk, tonneau, charge port and vents take a
  second press within 6 seconds. Charging: start / stop, the limit (5% a press) and the current (2 A a press), the
  charge port. Climate: on / off, the temperature, defrost, Keep / Dog / Camp mode, seat heaters and coolers, wheel heat.
  The entities are `TESLA` in `room-config.js`.

## 0.8.68 (2026-12-27)

- Apps is now "Apps / Settings", with a Settings screen for the remote in hand (after upstream's): Reload; Dock
  (the docked screen on or off, kc2 / kc3 remotes); Theme (Dark, Light, Auto: this remote only, on its next reload);
  Weather (the Rooms screen's weather line, this remote only, at once); Firmware (what it runs and what is offered);
  Problems (a freeze on the dock; OK clears it); About (name, address, serial, firmware, Brain, layout).

## 0.8.67 (2026-12-27)

- Sensors: the thermostat is off the Temperatures page, so its nine sensors fit on one page.

## 0.8.66 (2026-12-27)

- Sensors: the air monitor is called Rooftop Stairs (where it is moving).

## 0.8.65 (2026-12-27)

- Sensors: a Humidity group (Living Room, Kevin's Bathroom, upstairs and downstairs, and the downstairs, attic and
  garage server closets), and the Living Room, upstairs and downstairs temperatures on the Temperatures page.
- Sensors: an Air Quality group: the two UniFi air quality sensors (upstairs, downstairs), the rooftop stairs monitor and the
  three purifiers, each graded Good / Moderate / Poor from its worst reading (PM2.5, CO2, CO, the purifier's own
  rating), with the readings under it.

## 0.8.64 (2026-12-27)

- Apps > Sensors: the tablet dashboard's Sensors view on the remote. Four groups with a one-line summary each
  (Temperatures: the range; Doors: which are open; Motion; Leaks: all dry or which is wet), and a page for each group
  with every sensor's value and how long ago it changed. Open doors and motion in amber, a leak in red, offline in grey.
  Occupancy is by place (Living Room, Kevin's Room, Half Bath, Driveway): a place is occupied while any of its motion
  or presence sensors is on, and each place can name the remote's room it belongs to. Long lists get pages.
  The list is `SENSORS` in `room-config.js`.

## 0.8.63 (2026-12-27)

- Music: the foot of Now playing names the speaker it plays on (with its volume) instead of the key hints.

## 0.8.62 (2026-12-26)

- A remote that only reconnects after an add-on restart keeps the screens it had, so it is now told to reload when the
  layout changed (before, the black remote kept old screens and Music's Library button led to the remote's own NEEO
  screen).
- Music: the last song's cover and title also show while the speaker is idle.

## 0.8.61 (2026-12-26)

- Music: the cover of the song playing shows (Music Assistant players keep Home Assistant's copy of it in
  `entity_picture_local`).
- Music: on the Music screen, LEFT / RIGHT go to the previous / next song and OK plays or pauses.
- Music redrawn after upstream's Now playing: a 300 x 300 cover in the middle, the title and artist under it, a
  progress bar with the times, round previous / play-pause / next, Shuffle / Library / Repeat, and "Up next" from the
  speaker's queue. The library has its own screen, with a tile of covers and a count for each list.

## 0.8.59 (2026-12-26)

- Apps > Music: what plays on the Samsung The Frame 65 (cover, track, artist, album), previous / play-pause / next,
  and VOL / MUTE for that speaker. Library: Recently played, Playlists, Albums and Artists from Music Assistant, with
  covers, 7 to a page; an item plays on the speaker. It goes through Home Assistant's Music Assistant integration, so
  no Music Assistant token is needed. The speaker can be changed with `NEEO_MUSIC_SPEAKER` (one speaker for now).

## 0.8.58 (2026-12-26)

- Rooms screen: the black remote's label is "Kevin's Remote" (`REMOTE_LABEL` in `room-config.js`; others stay
  "<room> Remote").
- Apps: Security moved off the Rooms screen into a new Apps screen (the last row on Rooms), the place for what is not
  a room. BACK from Security goes to Apps.
- Checker: the docked-screen night test no longer fails after 23:00.

## 0.8.57 (2026-12-26)

- Rooms screen: the label says which remote it is ("Kevin's Room Remote", "Living Room Remote", "Kitchen Remote",
  "Rooftop Remote").

## 0.8.56 (2026-12-26)

- A remote no longer falls to NEEO's own screens when it wakes while the add-on is restarting or updating. Before, it
  looked the Brain up by name, found the real Brain and stayed with it until paired again. The add-on now gives the
  remote Home Assistant's name (`homeassistant`) as its Brain's name, so the remote keeps trying the add-on until it is
  back. The remote stores the new name once, the next time it checks in. In `relay` mode the Brain's own name is passed on.

## 0.8.55 (2026-12-26)

- Self-install: the record of which build each remote runs is now saved (it was lost at every add-on restart, so a
  remote had to start again before it could install by itself).

## 0.8.54 (2026-12-26)

- Rooms screen: each remote shows its own room on the left of the weather line (Kevin's Room on .103, Living Room on
  .104, Kitchen on .105, Rooftop on .106). Set in `REMOTE_ROOM` in `room-config.js`, by the remote's address.

## 0.8.53 (2026-12-26)

- License: MIT (LICENSE at the top of the repository), with credit to danieledge/neeo, which is MIT too.
- Live camera: 320x180 on kc2 remotes, so the picture no longer wobbles; full 448x252 on kc3 remotes, which swap
  frames instead of copying them. At most 3 frames a second.
- kc3 firmware (from upstream v20): the live picture without copying, and the version string 0.55.3 so the remote
  can tell it apart from stock. Set the remote's build word in `fw_remote` to `kc3`.
- Self-install: with `fw_self_install` on, a remote whose build word changed installs the new build by itself when it
  has sat on its dock, idle, for a few minutes (at most 3 tries a day). The log says "INSTALLED kc3 by itself".
- Poll stall guard: if a remote stops asking for screens after it wakes from the docked screen, the add-on holds the
  docked screen off for that remote. A new "Poll stall" sensor in Home Assistant shows when it happens.
- Docked screen: no header and no "Press any key" line; the clock, date, weather and playing are spaced to fill it.
- POWER held opens a Power menu: each room's "All off" and "Goodnight" style activities, anything in `POWER_MENU`
  in `room-config.js`, and "Turn off the remote".
- Rooms screen: the weather on top (`home_weather: false` hides it).
- `theme`: `dark` (as before), `light`, or `auto` (light while the sun is up).

## 0.8.52 (2026-12-24)

- After an update or restart of the add-on, a remote left on a screen keeps getting that screen's changes. Its buttons
  (such as the matrix sources) did not light up until the screen was opened again.

## 0.8.51 (2026-12-24)

- HDMI matrix: uses the OREI HDMI Matrix integration (`orei_hdmi_matrix.set_route` and its source pickers) instead of
  the Pyscript file, so Pyscript is no longer needed. Install the integration before this update.

## 0.8.50 (2026-12-23)

- Live camera: opening a camera screen counts as using the remote, so the live picture starts right after the add-on
  restarts (it waited for a key press).

## 0.8.49 (2026-12-23)

- Live camera straight from UniFi Protect (Home Assistant's camera stream did not deliver frames through the add-on):
  set `protect_host`, `protect_user` and `protect_password` (a local View Only user). The add-on finds each camera in
  Protect by name and reads its Low stream (else Medium, else High) with ffmpeg, through a TLS tunnel to the console's
  pinned certificate (`protect_fingerprint`, or the one first seen). Stream addresses and the password are never logged.

## 0.8.48 (2026-12-23)

- Firmware build **kc2**, for one remote (the black test remote, `fw_remote` names its build): kc1 plus upstream's
  see-through widget code (v4), whole-image updates (v14), the live camera picture (v15 / v16) and the docked screen
  (v18), each pinned to the stock bytes; the version stays 0.53.8, installed by hand like kc1. The other remotes keep kc1.
- **Docked screen** (kc2 remotes): on the dock the screen stays on with the time, date, weather and what is playing;
  brightness follows the room (`dock_brightness`, default 15-60), dark at night (`dock_night`, default 23:00-06:30).
  Any key or a lift goes back to where you were.
- **Live camera** (kc2 remotes): the open camera view plays live from Home Assistant's camera stream (no extra login).
- **Remotes in Home Assistant** over MQTT (the Mosquitto add-on): `ha_remotes` names them; each gets Awake, Last seen,
  Last key press, Last action, Screen, Picked up, Docked and Firmware build, and an "action" device trigger for automations.

## 0.8.47 (2026-12-23)

- Kitchen TV (and any Wi-Fi TV marked `slowWake`): if it misses a wake-up, the add-on sends it again every 12 s until Home Assistant reports it on, 3 tries in all, then picks the input. HDMI 1, the TV input and Power all do this. The screen shows "(try 2)" while it retries, and more presses while it wakes do nothing.

## 0.8.46 (2026-12-23)

- The Denon moved to the Living Room area, so its entities are `living_room_denon_avr_s970h…` now
  (`media_player.living_room_denon_avr_s970h` is zone 1, `..._2` zone 2); the remote follows.

## 0.8.45 (2026-12-23)

- The Living Room's Denon now goes through the Denon & Marantz AVR integration (zone 1 and zone 2) instead of the core Denon AVR one, so the old integration can be removed. Zone 1,
  zone 2, MUTE, CH (zone 2's volume), the inputs and the Kitchen TV's zone 2 volume all moved over.
- Sound mode: the Denon's category first (Movie / Music / Game / Pure), then the modes the receiver offers for it
  and the current input, then a **Sub** slider (the subwoofer's level, -12 to +12 dB in half steps), then Zone 2.
- A mode screen can have a `category` (a select shown as a row of buttons above its modes); numbers with a
  negative range show their sign and half steps (+1.5 dB).

## 0.8.44 (2026-12-22)
(0.8.43 was never installed: the same, with the door on a tap.)
- New room: Garage, below Rooftop. A Garage door tile (a long press presses the RATGDO's toggle button, a tap does
  nothing; shows open / closed and is lit while open; one press per 3 s) and a Lights tile (Front door, Backyard, Under stairs, Garage door light:
  on / off), with All lights off. No Climate tile there (`climate: false`).
- The Rooms list fits eight rows (the gaps shrink).
- All lights off turns off switches too (homeassistant.turn_off).

## 0.8.42 (2026-12-22)
- New room: Rooftop. Tiles: Rooftop TV (a placeholder until the TV and its Google TV are set up: Power, HDMI 1,
  Google TV, and the matrix's output 7, which already works), Music (not set up yet: the Harman Kardon or the zone
  amp), WLED inside, WLED outside, Climate (the thermostat, to turn the AC off: its air handler is on the roof).
- Each WLED, fully controllable: on / off and brightness, effect and palette (< >), speed and intensity sliders,
  Colour > (its colour screen), Presets > (a list of its presets), Audio on / off.
- New panel rows: `cycle` (< > through a light's effects or a select's options), `links` (buttons to a colour screen,
  an option list or a switch), compact `number` sliders; rooms can hide the Lights tile (`lightsTile: false`) and put
  Climate last (`climateLast`).

## 0.8.41 (2026-12-22)
- "Find my remote", step 1: at start the add-on searches its copy of the official firmware for the dock beep
  (sound strings, the code that loads them, the screen actions it knows) and logs what it finds (`fwscan`), with
  the full list in data/firmware/beep-scan.json. Read only: nothing is changed or sent to a remote.
- The default `fw_remote` lists all four remotes.

## 0.8.40 (2026-12-22)
- Kitchen activities: Google TV 2, Security Cams, Magic Mirror, Art Mode (Google TV 1 is gone). The matrix ones are
  lit while the kitchen's output shows them (`on`). In Home Assistant: *Kitchen Security Cameras* routed input 4
  (the Dashboard) and now routes input 5; a new *Kitchen Magic Mirror* script routes input 3.

## 0.8.39 (2026-12-22)
- Front Door Samsung 50 laid out like the Frame 65: a full-width Power, HDMI 1 and HDMI 2, *Backlight and colour >*
  (a Backlight slider with 0 / 25 / 50 / 75 / 100 buttons, and a Colour temperature slider), and big matrix source
  buttons (a source switches the display to HDMI 3, the matrix).
- Mode screens can hold several sliders (`numbers`, with `presets`); a big-layout TV can have a Power button
  (`powerButton`).

## 0.8.38 (2026-12-22)
- Rooms in a new order: Living Room, Kitchen, Front Door, Upstairs, Kevin's Room, then Security (CH + / - follow it).

## 0.8.37 (2026-12-22)
- Living Room: on every Living Room screen the arrows, OK, BACK and MENU go to Google TV 1, or on the matrix input
  to the matrix source (Google TV 2, Dashboard, Magic Mirror); BACK no longer leaves the room page (HOME does).
- Climate screens: UP / DOWN stay on the thermostat, as the screen says, also in rooms whose keys go to a TV.

## 0.8.36 (2026-12-22)
- Living Room: the Denon's matrix input is named *Videocore* now (it was Media Player), so the Matrix button and the
  matrix sources switched nothing on the Denon; they use the new name. A source a device does not list is logged.
- Living Room TV: bigger matrix source buttons.

## 0.8.35 (2026-12-22)
- Living Room TV: *Zone 1* in place of Mute All: tap to mute / unmute zone 1, shows its volume (lit while it plays),
  beside *Zone 2* (on / off, with its volume).
- The remote's MUTE on every Living Room screen mutes / unmutes both zones (`muteKey: 'all'`).

## 0.8.34 (2026-12-22)
- CH + / - is zone 2's volume only on the Living Room TV screen and its Sound mode and Picture mode screens; on the
  Living Room's other screens CH changes room again.

## 0.8.33 (2026-12-22)
- Living Room TV: the matrix list leaves out Google TV 1 (the Google TV button is the way to it) and Wall Plate 3
  (`matrix.hide`); a Zone 2 button beside Mute All (lit while on, with zone 2's volume).

## 0.8.32 (2026-12-22)
(0.8.30 and 0.8.31 were never installed: the same, with TV Audio shown as TV Audio and no zone 2 volume.)
(0.8.29, never installed, had the matrix on the old Living Room TV screen.)
- Living Room TV, new layout (`layout: 'av'`): *85 Samsung QLED* On / Off / HDMI 1; *Denon AVR* Google TV (CBL/SAT),
  Matrix (Media Player, matrix output 1) and XLR Input (the Denon's TV Audio input); *Sound mode >* (the Denon's zone 1 sound
  modes, and Zone 2 on / off with its volume as the Denon shows it) and *Picture mode >* (the Samsung's, with a Backlight slider); the matrix sources;
  Mute All.
- On the Matrix input the arrows and OK follow the matrix source (Google TV 2, Dashboard reload, Magic Mirror
  restart). *Google TV 1* picks the Denon's own Google TV input instead of routing the matrix: the Denon's second
  HDMI out feeds matrix input 1, so routing it to output 1 would loop (`matrix.self`).
- On every Living Room screen VOL is zone 1 and CH + / - is zone 2's volume (`chVolume`; HOME still leaves the room).
- Mode lists can hold a media player's sound modes (`sound`, `show`) and an On / Off toggle (`toggle`).

## 0.8.28 (2026-12-22)
- Kitchen TV laid out like the Frame 65: Matrix, HDMI 2, Art Mode and Zone 2 (one button, lit while the Denon's
  Zone 2 is on) as big buttons, *Sound output >* (TV speakers or Optical to the Denon), *Picture mode >* (without Eco)
  with a Backlight slider, and the matrix sources. The arrows and OK go to the TV, and on HDMI 1 they follow the
  matrix source (Google TV 2, Dashboard reload, Magic Mirror restart); VOL and MUTE stay on the Denon.
- A big-layout TV shows its extra buttons with the inputs; a `toggle` button is lit while its entity is on.

## 0.8.27 (2026-12-22)
- `fw_remote` takes several test remotes, separated by commas: `"10.0.1.103 63360202173500113, <address> <serial>"`.
  Each needs its full serial, as the remote reports it; every other remote still gets the Brain's own files.

## 0.8.26 (2026-12-22)
(0.8.25, never installed, had the fans and purifiers together on *Air & fan* screens.)
- Air purifier screens show the air: air quality, PM2.5 and filter life for the VeSync purifiers (Kevin's, Upstairs);
  PM10, PM2.5, PM1.0, odor, filter used and filter status for the Samsung one.
- Living Room: an Air purifier tile for the Samsung purifier: on / off, its modes (Smart, Max, WindFree, Sleep, Pet)
  and its air. The Ceiling fan toggle tile is gone.
- Ceiling fans move to their room's Climate screen (on / off and speed): Kevin's Room and Living Room. Kevin's
  ceiling fan is off the Lights screen.
- New: panel rows `stats` (read-only values, three a row) and `fan` with `presets` (a fan's modes as buttons); a
  room's `fans` on its Climate screen.

## 0.8.24 (2026-12-22)
- Frame 65 picture mode: Entertainment left off the list; a Backlight slider under the modes (0 to 50, the TV's
  own range). A mode list can now carry a slider (`modes[].number`).

## 0.8.23 (2026-12-22)
- Kevin's Room: the Upstairs tile is gone (Upstairs is its own room now); an Air purifier tile in its place for
  Kevin's purifier (on / off and speed), lit while it runs.

## 0.8.22 (2026-12-22)
- New room: Upstairs. Lights (Upstairs light, Laundry room, Rooftop stairs, Attic, with All lights off), the top of
  the stairs shade, an Air purifier screen (on / off and speed), a Laundry screen (washer and dryer: state, what it is
  doing, progress, time left, detergent / softener low, alarms) and a 3D printers screen (both P1S: state, progress,
  time left, the job's name, nozzle and bed temperature, layer, errors). The Laundry and 3D printer tiles light up
  while a machine runs.
- Picture tiles (blinds, purifier, laundry, printer) are drawn lit too, in the dark ink on amber.

## 0.8.21 (2026-12-22)
- Firmware test build "kc1" for ONE test remote: the official app image from the Brain (checked against its pinned
  bytes) with a Carolina Control start-up logo and upstream's speed patches (picture pacing, 200 ms state tick, first
  poll after a key at once, faster reconnect, slide and vsync timing). Version stays 0.53.8; no Wi-Fi power, radio or
  dock changes; recovery and bootloader never touched. Options: `fw_build` (makes and checks the build, serves
  nothing), `fw_serve` (offers it), `fw_remote` ("address serial": only that remote, and only after it has reported
  that serial, is ever offered it; every other remote gets the Brain's own files).
- The add-on records each remote's serial when it reloads its screens (layout 241 makes each reload once).

## 0.8.20 (2026-12-22)
- Slider ends: 1 or less counts as 0 and 99 or more as 100 (was 2 and 98).

## 0.8.19 (2026-12-22)
- Sliders dragged to the end: a value of 2 or less counts as 0 and 98 or more as 100 (a quick drag stopped at 3 or
  97). Sliders also send their action when let go (onRelease, logged as "(release)"), to find out whether the
  firmware reports the final position there; a quick drag sometimes sent nothing at all.

## 0.8.18 (2026-12-22)
From upstream danieledge/neeo (Dec 19-21), the parts that fit this add-on:
- Slides between screens take 150 ms (was the firmware's 350).
- After every button that calls Home Assistant, the remote is asked back at once until a second after the call ends,
  so new states (a light, a scene, a TV) show sooner.
- Screen values are sent only when they change (no longer all of them every 30 s): less traffic for the remotes.
- Robustness: a malformed request is answered 400 instead of stopping the add-on; a failed UDP send or a throwing
  action is logged, not a crash; stray errors no longer end the process; remote.log and guilogger.log rotate by size.
- The add-on stops at once on SIGTERM (it took ~10 s, the Supervisor's timeout): shorter restarts, so fewer remotes
  wake while it is down and fall back to the Brain.
- Home Assistant connection (upstream's ha.js): a socket stuck before authentication is reopened after 30 s, a slow
  start is no longer dropped mid-way, and missing credentials no longer stop the add-on.

## 0.8.17 (2026-12-22)
- Crash guard per remote: a remote that restarts 3 times within 3 minutes (as a new one does while pairing) gets the
  Brain's own screens for 3 quiet minutes and then a ReloadGUI(); the other remotes stay on ours. Before, the whole
  add-on went to relay and every remote fell to the Brain's screens.
- "Our interface is loaded" is kept per remote too: one remote on the Brain's screens no longer leaves the others
  without screen contents.
- Battery experiments removed (the remote fills its battery variables only into its own top bar; the white dots
  on the Rooms screen were the test slider's knob).

## 0.8.16 (2026-12-22)
- Battery experiment, third try: the picture's address arrived unfilled too. Now a hidden slider on the Rooms
  screen bound to the battery percentage; if the remote reports its change, the add-on logs `battery <ip>: slider ...`.

## 0.8.15 (2026-12-22)
- Battery experiment, second try: the action test is gone (the remote sent the variables as written). The Rooms
  screen has an 8 x 8 picture in its corner whose address carries the remote's battery variables; the add-on logs
  what arrives (`battery <ip>: ...`) and answers a blank picture.

## 0.8.14 (2026-12-22)
- Experiment: the Rooms screen's open action carries the remote's own battery variables (tr2.battery_percentage,
  tr2.not_charging, tr2.battery_state), to see whether the firmware fills them in.

## 0.8.13 (2026-12-22)
- Diagnostic: each log upload from a remote (POST /guilogger/...) is also written to the add-on log as one line
  (`guilog <ip> ...`), to find what the remotes report about their battery.

## 0.8.12 (2026-12-21)
- Blinds tiles in every room: a real roller-blind icon (Lucide `blinds`), drawn as a picture like the Rooms list,
  since the remote's own icon font has none. Icon and label sized to match the other tiles.

## 0.8.11 (2026-12-21)
- Frame 65 screen: a small "Sound / picture mode" heading over the two mode buttons (all buttons now 73 px tall).

## 0.8.10 (2026-12-21)
- Frame 65 mode lists: bigger buttons (two a row, up to 150 px tall). Sound mode leaves out Standard and Amplify
  (the External modes stay); Picture mode leaves out Eco. New mode option `hide`.
- Frame 65 screen: every button the same size (inputs, Art Mode, Sound mode, Picture mode and the 8 matrix
  sources, two a row, 76 px tall).

## 0.8.9 (2026-12-21)
- Kevin's Room Frame 65: Sound mode and Picture mode buttons on its screen. Each opens a list of the TV's own
  options with the current one lit; a tap selects another. New TV option `modes` (select entities).

## 0.8.8 (2026-12-21)
- Kevin's Room Frames 65 and 43: while a Frame is on its matrix input (HDMI 1), the arrows, OK, BACK and MENU
  follow what the matrix sends it, as on the Front Door TV: Google TV 1, Google TV 2, Magic Mirror (UP or OK
  restart), Dashboard (OK reload); Security Cams and the wall plates: none. VOL and MUTE always go to the Frame.
  On its other inputs a Frame keeps its own keys. New TV option `keysMatrix`.

## 0.8.7 (2026-12-21)
- POWER (and the Turn off button) turns a TV off with everything switched with it whenever any of them is on.
  Living Room: the TV, the Denon (zone 1) and the Google TV go off together, even when Home Assistant already shows
  the TV off but the Denon still on. Before, a press then turned them all on. New TV option `offAlso` for entities
  that go off with the TV but never on.

## 0.8.6 (2026-12-21)
- Front Door Samsung 50 on the matrix Dashboard: OK reloads the kiosk page (button.server_closet_homepage_kiosk_reload_page).

## 0.8.5 (2026-12-21)
- Front Door Samsung 50: the remote's keys follow what the matrix shows on output 3 (TV option `keys: 'matrix'`,
  set per source in `MATRIX.keys`). Google TV 1: the Living Room Google TV. Google TV 2: the Kitchen Google TV.
  Magic Mirror: UP or OK restarts it. Dashboard, Security Cams and the wall plates: no keys. Volume and Mute always
  go to the Samsung. The TV page says where the keys go, with Home and Back buttons for a Google TV.

## 0.8.4 (2026-12-21)
- Front Door Samsung 50: VOL and MUTE go to the Samsung itself (2 % a press), whatever the matrix is playing;
  the arrows, OK, BACK and MENU still run Google TV 2.

## 0.8.3 (2026-12-21)
- Front Door Samsung 50: the remote's arrows, OK, BACK, MENU and volume keys run Google TV 2 on its TV screen,
  with Home and Back buttons there.

## 0.8.2 (2026-12-21)
- Front Door Samsung 50: matrix output 3 (was 8).

## 0.8.1 (2026-12-21)
- Kitchen TV: one line at the top with HDMI 1, HDMI 2, Art Mode and Off (TV option `topRow: 'inputs'`).
- The Wi-Fi Frames (Kitchen 32, Kevin's 43) are back to waiting for the TV to be reported on before switching input
  (TV option `slowWake`); the faster start stays on the wired Frame 65.

## 0.8.0 (2026-12-21)
- The Brain is needed only for pairing. The add-on keeps the Brain's last good answer to each of the remote's own
  requests (its wake-up check per remote, the firmware manifest) and answers with it when the Brain is away
  (restarting, unplugged, cable out). Before, a remote that woke while the Brain was away fell back to the Brain's
  own screens and had to be paired again. Log uploads are answered too.
- Crash guard per remote: three boots of the same remote within three minutes. Before, two remotes starting or
  pairing within two minutes of each other sent every remote to the Brain's screens.

## 0.7.1 (2026-12-21)
- Faster TV start on an input button: the input is sent 4 s after waking the TV instead of waiting for Home Assistant
  to report it on (a Samsung is reported on only at the integration's next poll, ~10 s), and again once it does.
- The TV screen's status says "Turning on..." right away, and a second press while it wakes is ignored.

## 0.7.0 (2026-12-21)
- Faster screens: texts on a screen (levels, states, temperatures) are sent as values, so a change no longer makes the
  remote redraw the whole screen; only a layout change (a button lighting up) does. The whole screen is no longer
  re-sent every 30 s (values are; the screen at most every 5 minutes).

## 0.6.12 (2026-12-21)
- Kevin's Room lights: Shower renamed Kevin Bathroom.
- Upstairs: both purifiers get a speed slider (panel light rows may be fans).

## 0.6.11 (2026-12-21)
- Kevin's Room lights: Shower is the Kevin Bathroom group (shower and bathroom lights together), and Closet is
  replaced by the ceiling fan (On / Off and a speed slider). A light row may be a fan.
- Kevin's Room: the Purifier tile is replaced by an Upstairs screen: both purifiers On / Off, and the upstairs,
  laundry room, rooftop stairs and attic lights with sliders.
- Kevin's Room blinds: the top of the stairs shade too.

## 0.6.10 (2026-12-21)
- The add-on re-sends overrideBrainHost to the Brain whenever it starts and whenever the Brain has restarted (checked
  every 5 minutes): the Brain forgets it on a restart, and remotes paired after that went to the Brain's own screens.

## 0.6.9 (2026-12-20)
- Climate: the Downstairs Space Heater is now the local Tuya Local entity (climate.space_heater_heater); the
  cloud Tuya entity it used is disabled.

## 0.6.8 (2026-12-19)
- Living Room lights: the scenes are the Main Floor dashboard's three (Lights Bright, Mood Lights, Lights Off), and
  the All off button beside them is gone (room option `scenesAllOff: false`).

## 0.6.7 (2026-12-19)
- Living Room: the Christmas tree tile is replaced by Ambilight, which opens its own screen: Ambilight On / Off,
  an Ambilight brightness slider (number.tv_ambilight_brightness) and Warm white On / Off with a brightness slider
  (light.wled). New room option `panels` (switch, number and light rows).

## 0.6.6 (2026-12-19)
- Living Room lights: Kitchen is all the kitchen lights (cans, island, cabinets) as one row; its slider, On / Off and
  colour screen set all three. A light's `id` may be a list.

## 0.6.5 (2026-12-19)
- Living Room lights: Living room, Dining room, Foyer, Stairs and Kitchen (Light guide removed).
- A Lights screen takes up to six lights: with more than four, the scene buttons are shorter and the rows tighten
  (each light keeps its name, On / Off and slider).

## 0.6.4 (2026-12-19)
- Living Room blinds: the kitchen shade too (four shades).
- A room's blinds screen keeps Open / Close / Stop per shade up to four shades (was three); only more than four
  switches to the compact list titled All blinds.

## 0.6.3 (2026-12-19)
- Living Room MUTE is zone 1 only again (0.6.1 and 0.6.2 undone), and now right after VOL: the add-on remembers what it
  last set for 10 s instead of waiting for the receiver to report it.
- Living Room TV screen: a big Mute All button (both Denon zones; Unmute All when both are muted), Zone 2 on / off
  (lit when that is the state), and Home / Back sharing the row (no Mute there). New TV option `muteAll`.
- TV `buttons` light up when a turn_on / turn_off button matches its entity's state, and sit two a row when there are two.

## 0.6.2 (2026-12-19)
- Living Room: MUTE mutes both Denon zones at once (and unmutes both when both are muted). `volume.mute` takes a list.

## 0.6.1 (2026-12-19)
- Living Room: MUTE mutes and unmutes the Denon's zone 2 (VOL still zone 1). New TV option `volume.mute`.

## 0.6.0 (2026-12-19)
- Security: the Rooms list's last row (Climate is still on every room). Camera stills two a row, each refreshed about
  every 20 s while shown; tap one for a 448 x 252 picture every 5 s, OK or Refresh for a new one now, LEFT / RIGHT or
  Prev / Next for the other cameras. Pictures are JPEG cards from Home Assistant snapshots. Cameras in room-config.js
  `SECURITY`.

## 0.5.5 (2026-12-19)
- Colour buttons on a light's screen are bigger: two a row, filling the rest of the screen.

## 0.5.4 (2026-12-19)
- Frame 65 big buttons renamed: Game Console and Art Mode. New TV option `artLabel` names the art button.

## 0.5.3 (2026-12-19)
- Light colour: tap a light's name for its own screen with brightness, a warm-to-cool white slider, Warm / Neutral / Daylight, and eight colour swatches (only what the light supports).

## 0.5.2 (2026-12-19)
- `keysTv` per room: every screen of the room sends the remote's TV keys to one TV. On for Kevin's Room (the Frame 65).

## 0.5.1 (2026-12-19)
- After an update the remote reloads its screens by itself (no more MENU → Reload): each remote that is behind gets one reload request.

## 0.5.0 (2026-12-19)
- Ready to share: new name (NEEO Revived), store icon and logo, a Documentation tab, a full guide with screenshots.

## 0.4.x (2026-12-18 to 19)
- **0.4.9** HOME goes back one screen; HOME held opens Rooms from anywhere.
- **0.4.8** Shade sliders run open (left) to closed (right).
- **0.4.7** Shade sliders, and Stop all.
- **0.4.6** Sliders keep their position (sent as a variable, as the Brain does).
- **0.4.5** Light sliders (the remote's own) and an On / Off per light.
- **0.4.4** Rooms pictures sized to the remote's picture slots (no more blinking).
- **0.4.2–0.4.3** Rooms list: one button per room, icon left and name right, drawn as a picture; Geist font in the image.
- **0.4.1** Frame 65's input says "Google TV".
- **0.4.0** Several remotes: each keeps its own screen, updates and last room.

## 0.3.x (2026-12-18)
- **0.3.3** Big TV screens for the Frames: four large input / Art buttons; POWER turns the TV off.
- **0.3.2** Kevin's Room activities run their own scripts (Watch TV, Security Cams, Art Mode, Goodnight).
- **0.3.1** CH+ / CH− step through the rooms.
- **0.3.0** Rooms: Kevin's Room, Living Room, Kitchen, Front Door, with a shared Climate screen.

## 0.2.x (2026-12-18)
- **0.2.3** Climate: NEST and the downstairs space heater.
- **0.2.2** Hold MENU for the remote's Settings.
- **0.2.1** Home without status lines; BACK goes to the TV on TV screens.
- **0.2.0** First own screens: Kevin's Bedroom.

## 0.1.0 (2026-12-18)
- The add-on: danieledge/neeo as a Home Assistant add-on, relaying the remote to the Brain.
