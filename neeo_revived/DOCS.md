# NEEO Revived

Serves the NEEO remote its own screens from Home Assistant: rooms, TVs, lights, shades, climate, laundry and 3D
printers, and under **Apps / Settings** the cameras (Security), Music Assistant, the house's sensors
(Sensors), a car (Tesla) and the remote's own Settings. The NEEO Brain stays on the network for pairing; the remote
talks to this add-on.

Full guide with screenshots: <https://github.com/CarolinaControl/neeo-revived-ha-addon>

## Options

| Option | |
|---|---|
| `brain_ip` | The NEEO Brain's IP address. Reserve it in your router: if it changes, the remote falls back to the Brain's own screens. |
| `public_host` | Home Assistant's IP address, where the remote finds this add-on. |
| `mode` | `relay`: pass everything through to the Brain (the safe setting). `ours`: serve the house screens. |
| `ui_options` | Advanced, space-separated. `dryrun` logs every action instead of running it. |
| `fw_build` | `off`, or `kc1`: build and check the test firmware (serves nothing). |
| `fw_serve` | `true` offers that build, only to `fw_remote`. Leave `false` unless you test firmware. |
| `fw_remote` | `"<address> <serial> <build>"` of each test remote, separated by commas. The build word is `kc2` or `kc3`; without one the remote gets `fw_build`. Every remote not listed gets the Brain's own files. |
| `fw_self_install` | `true`: a listed remote whose build word changed installs it by itself the next time it sits on its dock, idle. |
| `theme` | `dark` (default), `light`, or `auto`: light while the sun is up, switched when the remote has been idle 45 seconds. |
| `home_weather` | `true` shows the weather on top of the Rooms screen. |
| `protect_host`, `protect_user`, `protect_password` | A UniFi Protect user for the live camera picture (kc2 and kc3 remotes). |

## Setup in short

1. Start the add-on in `relay` mode.
2. Open `http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>` once in a browser.
3. Pair the remote again: off, hold **BACK** while turning it on, choose the Brain, press the top of the Brain for
   one second when asked.
4. Set `mode` to `ours`, restart the add-on, reload the remote (hold **MENU** → *Reload*, or off and on).

Undo: `mode: relay`. Leave entirely: open the address in step 2 with the Brain's own IP last, and pair again.

## Keys

HOME: back one screen · HOME held: Rooms · CH+ / CH−: next / previous room · MENU held: the remote's Settings ·
VOL / MUTE / POWER: the room's main TV · POWER held: the Power menu (each room's "All off" and "Goodnight"
activities, the remote's own off) · on a TV screen the arrows, OK, BACK and MENU go to that TV · on Now playing
LEFT / RIGHT change the song and OK plays or pauses · on Tesla, unlock and anything that opens takes two presses.

## Your rooms

The rooms, TVs and entities are in `app/src/room-config.js` in the add-on repository. Fork it, describe your house,
and add your fork as the add-on repository. The same file holds the cameras (`SECURITY`), the Sensors groups
(`SENSORS`), the car (`TESLA`) and each remote's name on Rooms (`REMOTE_ROOM`, `REMOTE_LABEL`). See the guide for
every field.

## When something is off

- **The Brain's own screens are back:** check `brain_ip`, restart the add-on, pair the remote again.
- **A new remote says it cannot talk to the Brain:** point the remote back at the Brain (step 2 with the Brain's own
  IP last), pair it, let it update and join Wi-Fi, then step 2 with `public_host` again and pair once more.
- **A remote says Try again / Change brain:** it woke while the add-on restarted. Press **Try again** once the add-on
  runs (never Change brain).
- The log names every action from the remote and every Home Assistant call that failed.
