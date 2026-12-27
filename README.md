<p align="center"><img src="neeo_revived/logo.png" alt="NEEO Revived" width="250"></p>

<p align="center"><b>Give the NEEO remote a second life as a Home Assistant remote.</b><br>
A Home Assistant add-on that serves the NEEO remote its own screens: rooms, TVs and receivers, an HDMI matrix, lights and WLED, shades, climate and fans, a garage door, cameras, air purifiers, laundry and 3D printers, plus apps for Music Assistant, the house's sensors and a Tesla, driven live by Home Assistant. No cloud, no NEEO app, and it runs on the stock remote firmware (an optional patched firmware adds a docked screen and live camera).</p>

<p align="center"><img src="docs/screenshots/hero.png" alt="The Rooms list, Now playing from Music Assistant, the Sensors app and the Tesla app on the NEEO remote" width="100%"></p>

---

## What it does

The NEEO remote never talked to anything but its Brain. This add-on sits between the two: the remote is pointed at
Home Assistant, and the add-on answers in the Brain's own language, with screens it builds from your Home Assistant
entities. The Brain stays on the network for what only it can do (its radio pairs remotes and wakes them).

- **Rooms.** The remote starts on a list of your rooms, with the remote's own name (*Kevin's Remote*) and the
  weather on top. Each room has its own home screen with your activities (any script or scene), tiles for its TVs,
  lights, shades, climate and anything you want to toggle.
- **Apps / Settings.** The last row on Rooms, for what is not a room: **Security** (the cameras), **Music Assistant**, **Sensors** (temperature, humidity, air quality, doors, occupancy, leaks), **Tesla** (a car's battery,
  charging, locks and climate) and **Settings** (this remote's own settings).
- **TVs.** Power, art mode, inputs, an HDMI matrix (OREI) with every source on one screen, and the remote's hard keys
  sent to the TV: Samsung (`KEY_*`) or Android / Google TV (`DPAD_*`). Volume can go to the TV or to a receiver.
  POWER turns off the whole group (TV, receiver, streamer) when any of it is on.
- **Keys that follow the matrix.** On a TV fed by the HDMI matrix, the arrows and OK go to whatever the matrix shows
  there: the right Google TV, a button on a Magic Mirror or a dashboard, or nothing for a camera feed. Volume stays on
  the TV.
- **A TV and its receiver on one screen.** The `av` layout puts the TV's power and input on top, the receiver's
  inputs under it, then the matrix sources, then a *Zone 1* and a *Zone 2* button that each mute their zone and show
  its volume. VOL drives zone 1, CH + / − drives zone 2 on the TV's screens, and MUTE can mute every zone at once.
- **Sound and picture modes.** A TV's own lists (Samsung sound mode, picture mode) or a receiver's sound modes (Denon,
  with its Movie / Music / Game / Pure category on top and a Sub level slider) as big buttons, minus the ones you
  never use. Under a list there can be a slider (the backlight), an On / Off (a
  receiver's zone 2, with its volume), or a screen of sliders with preset buttons (backlight 0 / 25 / 50 / 75 / 100
  and colour temperature).
- **Activities that know what is showing.** An activity button lights up when it is what is on now, for example
  *Security Cams* while the matrix sends the cameras to the Kitchen TV.
- **Lights.** Scenes, an On / Off per light and the remote's own sliders for brightness.
- **Light colour.** Tap a light's name for its own screen: brightness, white from warm to cool (with Warm, Neutral
  and Daylight), and eight colours. Each light shows only what it can do.
- **WLED.** A screen per strip: brightness, the effect and palette stepped with < and >, speed and intensity sliders,
  and links to its colour, its presets and an audio-reactive switch.
- **Shades.** A slider per shade (left open, right closed), Open / Close / Stop, and all at once.
- **Climate.** Current temperature, the setting with − / +, and modes, for any number of thermostats or heaters.
  The room's ceiling fans sit underneath (On / Off and speed), and the remote's UP / DOWN change the first thermostat.
- **Garage door.** A tile that shows open / closed and opens or closes the door (a RATGDO button) on a **long
  press** only, so a stray tap does nothing.
- **Air purifiers.** On / Off, speed or modes, and the air quality, PM2.5 and filter life.
- **Security.** Up to 8 cameras as stills, two a row, under Apps / Settings. Tap one for a larger picture that
  refreshes every 5 seconds; OK refreshes it now, the arrows go to the next camera. On the patched firmware the
  larger picture is live, straight from UniFi Protect.
- **Music Assistant.** What plays on a speaker with its cover, the D-pad for previous / next and OK for play /
  pause, and the library (recently played, playlists, albums, artists) with covers. Through Home Assistant's own
  Music Assistant integration: no extra token.
- **Sensors.** The house at a glance: each group in one line (*2 open: Back Door*, *All dry*, *Occupied: Living
  Room*), then every sensor with its value and how long ago it changed.
- **Tesla.** The battery in big numbers, charging, locked or not, what is open, nine controls, and Charging and
  Climate screens. Unlocking and anything that opens takes a second press.
- **Power menu.** Holding POWER opens a menu of each room's *All off* and *Goodnight* activities, and the remote's
  own power-off.
- **Appliances and printers.** Read-only screens for a washer and dryer and for 3D printers (Bambu Lab): what each
  is doing, a progress bar, time left, the print's name, temperatures and layer, low detergent and errors. Their
  tiles light up while something runs.
- **Panels.** Any tile can open a screen of switches, sliders, lights, fans (on / off and speed), option steppers,
  links to more screens, read-only values and status rows.
- **Live state.** Everything follows Home Assistant: change a light in the app and the remote's slider moves.
- **Several remotes.** Each remote keeps its own place in the screens, its own name and its own settings (theme,
  weather, docked screen), and a remote in trouble falls back on its own without taking the others with it. Each can
  also appear in Home Assistant as a device (MQTT): awake, docked, its firmware, and its buttons as triggers.
- **Stays with Home Assistant.** A remote that wakes while the add-on is restarting waits for it (*Try again*)
  instead of going back to the Brain's screens.
- **Safe to try.** One switch (`mode: relay`) hands the remote straight back to the Brain's own screens.

Built on [danieledge/neeo](https://github.com/danieledge/neeo), a reverse-engineered NEEO brain server, which does
the hard part: the remote's protocol, picture format and firmware limits.

## Screenshots

| Rooms | A room | TV and receiver | Sound mode and zone 2 |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/rooms.png" width="200"> | <img src="docs/screenshots/room-home.png" width="200"> | <img src="docs/screenshots/tv-living-room.png" width="200"> | <img src="docs/screenshots/tv-modes.png" width="200"> |
| **Kitchen activities** | **Kitchen TV** | **Front Door TV** | **Backlight and colour** |
| <img src="docs/screenshots/kitchen.png" width="200"> | <img src="docs/screenshots/tv-kitchen.png" width="200"> | <img src="docs/screenshots/tv-front-door.png" width="200"> | <img src="docs/screenshots/tv-backlight.png" width="200"> |
| **Rooftop** | **WLED** | **Garage** | **Climate and fan** |
| <img src="docs/screenshots/rooftop.png" width="200"> | <img src="docs/screenshots/wled.png" width="200"> | <img src="docs/screenshots/garage.png" width="200"> | <img src="docs/screenshots/climate.png" width="200"> |
| **Lights** | **Shades** | **Frame 65** | **Picture mode** |
| <img src="docs/screenshots/lights.png" width="200"> | <img src="docs/screenshots/blinds.png" width="200"> | <img src="docs/screenshots/tv-frame65.png" width="200"> | <img src="docs/screenshots/tv-picture.png" width="200"> |
| **Upstairs** | **Laundry** | **3D printers** | **Air purifier** |
| <img src="docs/screenshots/upstairs.png" width="200"> | <img src="docs/screenshots/laundry.png" width="200"> | <img src="docs/screenshots/printers.png" width="200"> | <img src="docs/screenshots/purifier.png" width="200"> |
| **Apps / Settings** | **Music Assistant** | **Sensors** | **Tesla** |
| <img src="docs/screenshots/apps.png" width="200"> | <img src="docs/screenshots/music.png" width="200"> | <img src="docs/screenshots/sensors.png" width="200"> | <img src="docs/screenshots/tesla.png" width="200"> |
| **Settings** | **Power menu** | **Docked screen** | **Cameras** |
| <img src="docs/screenshots/settings.png" width="200"> | <img src="docs/screenshots/power.png" width="200"> | <img src="docs/screenshots/docked.png" width="200"> | <img src="docs/screenshots/security.png" width="200"> |

### A TV, a receiver and the matrix

| Living Room TV | Sound mode |
|:---:|:---:|
| <img src="docs/screenshots/tv-living-room.png" width="240"> | <img src="docs/screenshots/tv-modes.png" width="240"> |

The Living Room's 85" TV is fed by a Denon receiver, and the receiver by a Google TV and by matrix output 1. One
screen covers all three: the TV's On / Off / HDMI 1, the Denon's inputs (Google TV, Matrix, XLR Input), the matrix
sources (tap one to route it; the Denon switches to the matrix by itself), and the two zones. *Sound mode >* has the
Denon's category (Movie / Music / Game / Pure), its sound modes, a Sub slider, and Zone 2 On / Off with its volume; the remote's CH + / − set zone 2's volume while
you are on these screens. BACK and the arrows go to the Google TV or to whatever the matrix shows.

| Front Door TV | Backlight and colour |
|:---:|:---:|
| <img src="docs/screenshots/tv-front-door.png" width="240"> | <img src="docs/screenshots/tv-backlight.png" width="240"> |

The Front Door's Samsung 50 gets a Power button, HDMI 1 / HDMI 2, a *Backlight and colour* screen (five backlight
presets plus sliders) and big matrix buttons. Its arrows and OK follow the matrix source (here Google TV 2).

### Rooftop and Garage

| Rooftop | WLED | Garage |
|:---:|:---:|:---:|
| <img src="docs/screenshots/rooftop.png" width="200"> | <img src="docs/screenshots/wled.png" width="200"> | <img src="docs/screenshots/garage.png" width="200"> |

The Rooftop has a tile per WLED strip (inside and outside) and Climate last, since the air handler is up there.
The Garage door tile works on a long press; the Lights tile holds the yard, stair and opener lights.

### Light colour

Every light that can change colour has a **>** after its name. Tap it:

| Lights | One light |
|:---:|:---:|
| <img src="docs/screenshots/lights.png" width="240"> | <img src="docs/screenshots/light-colour.png" width="240"> |

The white slider runs across the light's own range (here 2000 K to 6535 K); the colour that is on has a white frame.
A light that only dims gets no **>** and no colour screen.

### Apps / Settings

The last row on Rooms opens a list of apps: whatever is not a room. Each app shows only when its entities exist in
Home Assistant.

| Apps / Settings | Rooms |
|:---:|:---:|
| <img src="docs/screenshots/apps.png" width="240"> | <img src="docs/screenshots/rooms.png" width="240"> |

### Security

Under Apps / Settings. Each still refreshes about every 20 seconds while the screen is open, one camera at
a time, so the remote's Wi-Fi is never flooded; nothing is fetched while no remote is looking.

| Cameras | One camera |
|:---:|:---:|
| <img src="docs/screenshots/security.png" width="240"> | <img src="docs/screenshots/camera.png" width="240"> |

Pictures are Home Assistant camera snapshots (`camera_proxy`), sent to the remote as small JPEGs: 216 × 150 in the
grid, 448 × 252 for one camera. On the stock firmware they are stills. On the patched firmware (kc2, kc3) the one
camera screen is live, a few frames a second straight from UniFi Protect (`protect_host`, `protect_user`,
`protect_password`): 320 × 180 on kc2, the full 448 × 252 on kc3.

### Music Assistant

What plays on one Music Assistant speaker (`NEEO_MUSIC_SPEAKER`, here the Samsung The Frame 65), and the library.

| Now playing | Library | A list |
|:---:|:---:|:---:|
| <img src="docs/screenshots/music.png" width="240"> | <img src="docs/screenshots/music-library.png" width="240"> | <img src="docs/screenshots/music-list.png" width="240"> |

- **Now playing:** a 300 × 300 cover, the title, artist and album, a progress bar, previous / play-pause / next,
  Shuffle / Library / Repeat, what comes next, and the speaker with its volume. **LEFT / RIGHT** change the song,
  **OK** plays or pauses, **VOL / MUTE** drive the speaker.
- **Library:** Recently played, Playlists, Albums and Artists, each a tile of covers with a count; a list shows 7
  items a page with their covers, and picking one plays it on the speaker.
- It all goes through Home Assistant's Music Assistant integration (`music_assistant.get_library`, `get_queue`,
  `play_media`), so the add-on needs no Music Assistant token.

### Sensors

The house's sensors in groups (`SENSORS` in `room-config.js`): Temperatures, Humidity, Air Quality, Doors, Occupancy
and Leaks.

| Sensors | Air Quality | Occupancy | Temperatures |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/sensors.png" width="200"> | <img src="docs/screenshots/sensors-air.png" width="200"> | <img src="docs/screenshots/sensors-occupancy.png" width="200"> | <img src="docs/screenshots/sensors-temps.png" width="200"> |

- **Sensors** shows each group in one line: the range of temperatures and humidity, which doors are open, which
  places are occupied, whether everything is dry. Open doors and occupied places are amber, a leak is red, offline
  sensors grey.
- **Each group** lists every sensor with its value and how long ago it changed (9 to a page, then pages).
- **Air quality** grades each place Good / Moderate / Poor from its worst reading: PM2.5 (12 / 35), CO2 (1000 / 1500
  ppm), CO (5 / 9 ppm) and a purifier's own rating, with the readings under it.
- **Occupancy** is by place, not by sensor: a place lists every motion or presence sensor in it and is occupied while
  any of them is on. A place can name the room it belongs to, ready for rooms that show it themselves.

### Tesla

One car (`TESLA` in `room-config.js`, through the Teslemetry integration), with the name you give it.

| The car | Charging | Climate |
|:---:|:---:|:---:|
| <img src="docs/screenshots/tesla.png" width="240"> | <img src="docs/screenshots/tesla-charging.png" width="240"> | <img src="docs/screenshots/tesla-climate.png" width="240"> |

- **The car:** the battery in big numbers with a bar, charging (power, full at, the limit), locked or **UNLOCKED**,
  Sentry, inside and outside temperature, home, and anything open. Nine controls: lock, climate, Sentry, frunk,
  tonneau, charge port, flash, honk and the vent windows.
- **A second press:** unlock, the frunk, the tonneau, the charge port and the vents only act on a second press within
  6 seconds (the first turns the button amber: *Press again*). Locking is one press; flash and honk once every 3 s.
- **Charging:** start or stop, the charge limit (5% a press), the current (2 A a press), energy added, and the port.
- **Climate:** on or off, the temperature, defrost, Keep / Dog / Camp mode, the seat heaters and coolers and the wheel.

### Settings

This remote's own settings, after upstream's Settings screen.

| Settings | Power menu | Docked screen |
|:---:|:---:|:---:|
| <img src="docs/screenshots/settings.png" width="240"> | <img src="docs/screenshots/power.png" width="240"> | <img src="docs/screenshots/docked.png" width="240"> |

| Row | |
|---|---|
| Reload | Loads the screens again (it says when a change waits for it) |
| Dock | The docked screen on or off (patched firmware) |
| Theme | Dark, Light or Auto (light while the sun is up), this remote only, on its next reload |
| Weather | The weather on Rooms, this remote only |
| Firmware | What it runs and what is offered (`kc3 (0.55.3), up to date`) |
| Problems | A freeze on the dock (the docked screen is then held off); OK clears it |
| About | The remote's name, address, serial and firmware, the Brain and Home Assistant |

<sub>Rendered from the add-on's own output with a snapshot of a real house (`dev/check.mjs`; rooms 0.8.44, 22 Dec 2026;
apps 0.8.69, 27 Dec 2026). On the remote, text uses its built-in font and the icons come from its own icon set; the
room buttons, tiles and rows drawn as pictures are exactly as shown. The camera pictures and album covers are drawn
stand-ins, the playlists are example names, and the washer and one printer are shown busy with example values.</sub>

## Requirements

- **Home Assistant OS or Supervised** (the add-on store).
- **A NEEO Brain** on firmware 0.53.x, on the same network, with a **reserved IP address** in your router.
- **A NEEO remote** paired to that Brain (it updates itself to the Brain's remote firmware, 0.53.8).
- Your devices already in Home Assistant: lights, covers, `media_player` and `remote` entities for the TVs, climate,
  cameras, scripts or scenes for activities. For an OREI HDMI matrix, a service that routes an input to an output
  (by default `orei_hdmi_matrix.set_route` with `input_id` and `output_id`, from the
  [OREI HDMI Matrix integration](https://github.com/CarolinaControl/py-orei-matrix)).

Tip: try it with a **spare** Brain and remote first, so a working NEEO setup is never touched.

## Install

1. **Add the repository.** In Home Assistant: *Settings → Add-ons → Add-on store → ⋮ → Repositories*, add
   `https://github.com/CarolinaControl/neeo-revived-ha-addon`.
2. **Install NEEO Revived** and set its options:

   | Option | What to put |
   |---|---|
   | `brain_ip` | The Brain's (reserved) IP address |
   | `public_host` | Home Assistant's IP address: where the remote will find the add-on |
   | `mode` | `relay` to start with (everything passes through to the Brain), then `ours` |
   | `ui_options` | Leave empty (advanced switches; `dryrun` logs actions instead of running them) |
   | `fw_build`, `fw_serve`, `fw_remote`, `fw_self_install` | Leave `off`, `false` and empty unless you want the patched firmware (see *Patched firmware* below) |
   | `ha_remotes` | Optional: `"<address> <name>"` of remotes to show in Home Assistant as devices (MQTT) |
   | `dock_brightness`, `dock_night` | The docked screen's brightness range and its dark hours (patched firmware) |
   | `protect_host`, `protect_user`, `protect_password` | Optional: a UniFi Protect user for the live camera (patched firmware) |
   | `theme`, `home_weather` | `dark` / `light` / `auto`, and the weather on Rooms (each remote can change both in its Settings) |

3. **Start it.** The log shows `[brain] :3000 -> <brain_ip>:3000` and `[run] fonts: 3 Geist faces`.
4. **Point the remote at the add-on.** Open this address once in a browser, with your own addresses:
   ```
   http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>
   ```
   The Brain answers `WITH_GREAT_POWER_COMES_GREAT_RESPONSIBILITY`.
5. **Pair the remote again.** Turn it off, hold **BACK** while turning it on, choose your Brain, and press the top of
   the Brain for one second when the remote asks. In `relay` mode it shows the Brain's usual screens.
6. **Switch to your screens.** Set `mode` to `ours`, restart the add-on, and reload the remote (hold **MENU**, then
   *Reload*, or turn it off and on). It comes up on **Rooms**.

### Adding a remote straight out of the box

A new remote has old firmware and no Wi-Fi yet, so it can only reach the Brain over the Brain's radio. While the
remote is pointed at the add-on it fails with *Cannot talk to your NEEO Brain*. So:

1. Point the remote back at the Brain for a moment: open the step-4 address with the **Brain's own IP** last.
2. Pair the new remote with the Brain. It updates its firmware (keep it on the dock) and joins your Wi-Fi.
3. Once it is on Wi-Fi, open the step-4 address with `public_host` last again, and pair the remote once more.
4. Reserve its IP address in your router: the add-on keeps each remote's place by its address.

To undo: set `mode` back to `relay`; to leave the add-on entirely, open the step-4 address with the Brain's own IP
in place of `public_host` and pair the remote again.

## Using the remote

| Key | What it does |
|---|---|
| **HOME** | Back one screen (the same as the ‹ arrow at the top) |
| **HOME** held | The Rooms list, from anywhere |
| **CH+ / CH−** | Next / previous room (on a TV with `chVolume`: its second zone's volume) |
| **MENU** held (Rooms, a room) | The remote's own Settings (Reload is there) |
| **VOL / MUTE** | The room's main TV (or its receiver); with `muteKey: 'all'`, MUTE mutes every zone |
| **POWER** | The room's main TV on / off; held: the Power menu (*All off*, *Goodnight*, the remote's own power-off) |
| On a TV screen | Arrows, OK, BACK and MENU go to that TV; POWER turns it off |
| On Climate | Up / down change the first thermostat |
| On the Garage door tile | Hold it to open or close the door (a tap does nothing) |
| On a camera | OK refreshes the picture; LEFT / RIGHT previous / next camera |
| On Now playing | LEFT / RIGHT previous / next song; OK play / pause; VOL / MUTE the speaker |
| On Tesla | Unlock, frunk, tonneau, charge port and vents: press twice |

## Your house

Everything the remote shows comes from one file,
[`neeo_revived/app/src/room-config.js`](neeo_revived/app/src/room-config.js). Fork this repository, describe your
rooms there, and add your fork as the add-on repository. The file in this repository is a complete, working example.

```js
export const ROOMS = [
  {
    key: 'living', name: 'Living Room', icon: 'sofa',
    activities: [{ id: 'script.living_room_watch_tv', name: 'Watch TV' }],
    tvs: [{
      name: 'Living Room TV', media: 'media_player.living_room_tv',
      keys: { style: 'androidtv', remote: 'remote.living_room_streamer' },
      volume: { media: 'media_player.receiver' },
      inputs: [['HDMI 1', 'Google TV'], ['HDMI 2', 'Game']]
    }],
    lights: [{ id: 'light.living_room', name: 'Ceiling' }],
    scenes: [{ id: 'scene.living_room_relax', name: 'Relax' }],
    blinds: [{ id: 'cover.living_room_shade', name: 'Window' }],
    toggles: [{ id: 'fan.living_room', name: 'Fan', icon: 'refresh' }]
  }
];
```

| Room field | |
|---|---|
| `key`, `name`, `icon` | Short id, the name shown, and the room's icon (`bed`, `sofa`, `kitchen`, `home`, `stairs`, `sun`, `garage`) |
| `activities` | Big buttons on the room's home: scripts or scenes; `on: [entity, state]` lights one while that is true |
| `tvs` | One screen each; the first is the room's main TV (POWER, VOL) |
| `lights`, `scenes`, `allOff` | Up to 6 lights with sliders (a `fan.*` gets On / Off and speed), up to 8 scenes, the lights *All lights off* turns off |
| `blinds` | Up to 8 shades; more than 4 get the compact one-row-each layout |
| `toggles` | Extra tiles that toggle one entity, or `{ name, icon, press, state }`: a tile that presses a button on a long press and shows `state` (a garage door) |
| `fans` | Up to 2 ceiling fans on the room's Climate screen |
| `climate: false`, `climateLast`, `lightsTile: false` | No Climate tile; Climate as the last tile; no Lights tile (e.g. lights that live in panels) |
| `chVolume` | `{ media, step }`: CH + / − set this media player's volume on the room's TV screens (a receiver's zone 2) |
| `panels` | Extra tiles that open a screen of up to 6 rows: `switch` (On / Off), `number` (a slider over its range; `compact: true` for a short one), `light` (On / Off and brightness, or a fan's speed), `fan` with `presets: true`, `cycle` (< and > through a select's or a light effect's options), `links` (buttons to a light's colour screen, a select's options or a toggle), `stats` (read-only values) or `status` (read only, below). `state` lights the tile while that entity is on; `active: [[entity, [states]]]` and `activeText` light it while any entity is in one of those states |
| `status` row | `state`, `detail` (what it is doing now), `active` (the states that count as busy), `pct`, `left` (minutes or hours), `task`, `facts: [{ label, id, of }]`, `alerts: [{ id, label, not }]` |
| `keysTv` | Optional: index of a TV that gets the remote's TV keys (arrows, OK, BACK, MENU, VOL) on every screen of the room |

| TV field | |
|---|---|
| `media` | Its `media_player`: state, source, power |
| `power` | More entities switched on and off with it (a receiver, a streamer) |
| `keys` | `{ style: 'samsung' \| 'androidtv', remote }`: where arrows, OK, BACK, MENU go; or `'matrix'`: they follow the matrix source (`MATRIX.keys`) |
| `keysMatrix` | Keep `keys`, but while the TV is on its matrix input the arrows and OK follow the matrix source |
| `offAlso` | Entities only switched off with it |
| `volume` | `{ media, step }`: VOL / MUTE to a receiver instead of the TV |
| `muteAll` | Media players for a big Mute All button on the TV screen (e.g. both zones of a receiver) |
| `inputs`, `inputsOn` | `[[source, label], ...]` and the `media_player` that switches them (default `media`) |
| `art`, `artLabel` | A Samsung Frame's art mode switch, and the name on its big button (default `Art`) |
| `matrix` | `{ output, sensor, input }`: the HDMI matrix output feeding it, its sensor, the TV input it is wired to; `hide` leaves sources off, `self` reaches a source by switching an input instead of routing (no loops) |
| `layout: 'big'` | Inputs and Art as four big buttons (`powerButton: true` adds a Power button above them) |
| `layout: 'av'` | A TV and its receiver: TV power and input, the receiver's `inputs`, the matrix, Zone 1 / Zone 2 |
| `muteKey: 'all'` | The remote's MUTE mutes or unmutes every player in `muteAll` |
| `modes`, `modesLabel` | `[{ name, id, hide }]`: buttons that open a `select` entity's options (sound mode, picture mode), minus `hide`. Or `sound` (a receiver's sound modes, `show` to pick), with `number` (a slider under the list), `toggle` (an On / Off, e.g. zone 2), or `numbers: [{ id, name, presets }]` (a screen of sliders with preset buttons) |
| `slowWake`, `topRow` | A TV on Wi-Fi (an input waits until it is on); `'inputs'` puts inputs, Art and Off on one line |
| `buttons`, `powerOnSteps` | Extra service buttons; what follows a power on (`wait`, `source`, `route`) |

`MATRIX` names the matrix's sources and service (and `keys`: where the remote's keys go for each source), `CLIMATES` lists the thermostats, `SECURITY` the cameras (up to 8,
`{ id, name }`; none: no Security app). `SENSORS` the Sensors app's groups, `TESLA` the car's entities,
`POWER_MENU` extra Power menu buttons, `REMOTE_ROOM` and `REMOTE_LABEL` each remote's room and the name on Rooms.
After a change, bump `version` in
[`neeo_revived/config.yaml`](neeo_revived/config.yaml), push, and update the add-on in Home Assistant.

**Check before you push:** `node dev/check.mjs <a folder with the app's node_modules>` builds every screen against
`dev/states.json`, checks the remote's rules (plain ASCII text, every element on screen, picture sizes, every screen
reachable), dry-runs every button and key, and writes `dev/preview.html`.

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| The remote shows the Brain's own screens again | It could not reach the add-on or the add-on could not reach the Brain. Usually the **Brain's IP changed**: reserve it in the router, fix `brain_ip`, restart, pair again (step 5). Also avoid using the remote while the add-on restarts. |
| Pictures blink in and out | The remote holds pictures in fixed slots by size, and big ones run out. Keep pictures at most 448 × 76 (`dev/check.mjs` warns). |
| A screen did not change after an update | The add-on asks each remote to reload when its screens are out of date; that happens the next time the remote wakes. If not, hold **MENU** and *Reload*, or turn the remote off and on. |
| One remote is back on the Brain's screens for a few minutes | The crash guard: a remote that starts 3 times within 3 minutes gets the Brain's screens until it has been quiet for 3 minutes, then reloads ours. The other remotes are not affected. |
| A remote says *Try again* or *Change brain* | It woke while the add-on was restarting. Press **Try again** once the add-on runs (never *Change brain*). |
| A remote shows the Brain's screens after being off while the add-on was down | Only before 0.8.56 (or a remote that has not checked in since): it found the real Brain by name and stayed. Pair it again (step 5); from then on it waits for the add-on. |
| A new remote says *Cannot talk to your NEEO Brain* | See *Adding a remote straight out of the box*. |
| Button does nothing | The add-on log names every action and every Home Assistant call that failed. With `ui_options: dryrun` it logs calls without running them. |

## Patched firmware (optional)

Everything above runs on the remote's stock firmware. The add-on can also offer remotes you list a patched copy of
that firmware, built in the add-on from the Brain's own file. Each patch is one of danieledge/neeo's, applied only
where the original bytes are exactly as expected; the recovery and bootloader images are never changed.

| Build | What it adds |
|---|---|
| `kc1` | A custom start-up logo (`neeo_revived/app/assets/carolina-control.png`) and the speed patches: faster picture drawing, a 200 ms state tick, the first poll right after a key, faster reconnects. Version 0.53.8. |
| `kc2` | kc1, plus see-through pictures, the whole-image update, the **docked screen** (clock, date, weather, what is playing; brightness by `dock_brightness`, dark at `dock_night`) and the **live camera** at 320 × 180. Version 0.53.8. |
| `kc3` | kc2, with the live camera at the full 448 × 252 (frames swapped, not copied) and its own version, 0.55.3, so it can **install by itself on the dock**. |

`fw_build` names the default build and `fw_serve: true` offers builds, only to the remotes in `fw_remote`:
`"<address> <serial> <build>"`, several separated by commas (no build word: `fw_build`). Every other remote gets the
Brain's own files.

**The first install (stock or kc1 to kc2), by hand:**

1. Restart that remote on its dock. It downloads the files (the add-on log shows `FW-PATCH ... PATCHED app image`).
2. Turn it fully off: hold POWER about 15 seconds until the screen goes dark (or *Turn off the remote* in the Power
   menu).
3. Hold POWER + MUTE together until the *NEEO Bootloader* menu shows. **The remote does not need to be on the dock
   for this**: if it keeps turning itself back on while docked, lift it off for steps 2 and 3.
4. Press OK. It installs in about a minute (keep it charged; set it back on the dock if the battery is low).

**After that, by itself:** with `fw_self_install: true`, a remote on kc2 or kc3 whose build word changes installs the
new build the next time it sits idle on its dock for a few minutes (the log says `INSTALLED kc3 by itself`; at most 3
tries a day). Let it reload once on the old word first, so the add-on knows what it runs.

A remote on kc3 reports 0.55.3: if it is taken out of `fw_remote`, or pointed back at the Brain, the Brain offers it
0.53.8 and it goes back to stock by itself. To leave kc3 on purpose, change its word to `kc2` and leave it docked.
Never press MENU in the bootloader menu (it reinstalls from the server), and never change the bootloader.

## Status

In use in one house since 18 December 2026 with four remotes (Kevin's, Living Room, Kitchen and Rooftop), on the
patched firmware since 22 December (the black remote on kc3, installed by itself on its dock on 26 December).
Verified on the remote: the Rooms list, rooms, TVs and their keys (also following the matrix), the Living Room's TV,
receiver and two zones, activities, light sliders and colour, shades, climate and fans, air purifiers, cameras,
sound and picture modes, laundry and 3D printers, the docked screen, the Power menu, Music Assistant, Sensors, Tesla
and Settings, several remotes at once, and a remote waiting out an add-on restart. The room setup is a file in a fork,
not yet a form in Home Assistant.

## Repository

```
neeo_revived/            the add-on (Home Assistant builds the image from here)
  config.yaml            name, version, options
  Dockerfile, run.sh     the image and its start
  app/                   danieledge/neeo at the commit in UPSTREAM_COMMIT, plus:
    src/room.js          the screens, keys and actions (in place of upstream's src/ui.js)
    src/room-config.js   your house: rooms, cameras, sensors, the car, each remote's name
    src/music.js         Music: the library and queue through Home Assistant's Music Assistant integration
    src/live.js          the live camera (UniFi Protect, patched firmware)
    src/fwpatch.js, src/fwself.js   the firmware builds and the install on the dock
    tools/fw/build_kc.py the test firmware build (only with fw_build)
    assets/              the test firmware's start-up logo
  fonts/                 Geist (SIL OFL) for the pictures
dev/                     check.mjs, the state snapshot, preview.html (not part of the image)
LICENSE                  MIT
docs/screenshots/        the pictures in this README
```

## Credits

- [danieledge/neeo](https://github.com/danieledge/neeo) (MIT) by Daniel Edge: the brain server, picture renderer and
  the firmware research this is built on, and the design of the Music Assistant and Settings screens.
- [Geist](https://vercel.com/font) by Vercel (SIL Open Font License 1.1, `neeo_revived/fonts/OFL.txt`).
- [Lucide](https://lucide.dev) icons (ISC).
- The Carolina Control logo is Carolina Control's own.

This add-on is MIT licensed (`LICENSE`).

NEEO is a trademark of its owner. This project is not affiliated with or endorsed by NEEO or Control4.
