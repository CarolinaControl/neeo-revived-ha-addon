# NEEO Revived: Home Assistant add-on (test)

A Home Assistant add-on that runs [danieledge/neeo](https://github.com/danieledge/neeo), a custom brain server for
a NEEO remote. The remote talks to the add-on, which can relay to a real NEEO Brain or serve its own screens driven by
Home Assistant.

**Status: test.** Built for one spare Brain and one spare remote, kept apart from a working NEEO setup.

## Install

1. In Home Assistant: Settings → Add-ons → Add-on store → ⋮ → Repositories, add
   `https://github.com/CarolinaControl/neeo-revived-ha-addon`.
2. Install **NEEO Revived (test)**, check the options, and start it.

## Options

| Option        | Meaning                                                                   |
|---------------|---------------------------------------------------------------------------|
| `brain_ip`    | IP of the real NEEO Brain the remote is paired with                       |
| `public_host` | IP of the Home Assistant host (where the remote will reach the add-on)    |
| `mode`        | `relay` (pass through to the Brain), `test`, or `ours` (add-on's screens) |
| `ui_options`  | Optional space-separated UI option words passed to the server             |

The add-on uses the host network (TCP 3000, UDP 3201; simulator on 3210 at `/sim/`) and reaches Home Assistant
through the Supervisor, so no token is needed.

## Pointing the remote at the add-on

```
GET http://<brain_ip>:3000/projects/home/tr2/overrideBrainHost/<public_host>
```

then re-pair the remote. To undo, send the same URL with the Brain's own IP and re-pair.

## Credits

The app in `neeo_revived/app/` is from [danieledge/neeo](https://github.com/danieledge/neeo) (ISC licence), at the
commit in `neeo_revived/app/UPSTREAM_COMMIT`. NEEO is a trademark of its owner; this project is not affiliated with it.
