# Event Reel Card

A Home Assistant dashboard card that shows **one compact timeline of the day's events**:

- door, lock and presence changes, grouped so one entry is one row
  (`Front door: Unlocked · Open · Closed · Locked`)
- camera activity with **animated previews** and the **exact recorded clip** from
  [Frigate](https://frigate.video), played inline
- AI descriptions from Frigate GenAI review summaries, the companion
  [Event Reel integration](https://github.com/oddhus/event-reel) or
  [LLM Vision](https://github.com/valentinfrlch/ha-llmvision), merged with the matching
  video
- Nest doorbell clips for doorbell events described by AI, and, if you like, Nest
  rings, people and motion as rows of their own
- any event you log yourself

[![Open in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=oddhus&repository=event-reel-card&category=plugin)

<p>
  <img src="docs/demo.gif" alt="The card in use: the People filter chip narrows the timeline, dragging along the day strip highlights the nearest events, a lock bounce opens to show each step, and an AI event opens with its picture and description" width="420">
</p>

> **Status:** early release. Versions follow [Semantic Versioning](https://semver.org/);
> while the version is 0.x, options may still change between minor versions (see the
> [changelog](CHANGELOG.md)). The design and roadmap are in [PLAN.md](PLAN.md).

## Features

- **Compact by default.** Bursts of door and lock changes collapse into one row, a
  bouncing lock collapses into `Unlocked ×5`, and runs of camera events on the same camera
  group into `3× Entrance`.
- **Video first.** Camera rows show a muted, looping preview while they're on screen (at
  most six at once). Tap a row to play the exact clip over HLS, widen it by ±30 s, or
  download it.
- **One row per moment.** An AI description and the Frigate review it belongs to become one
  row. A second description of the same visit shows inside that row. An AI description on
  a Frigate camera with no review gets the recording around it as its clip, and, with
  Frigate integration 5.16.0 or newer, an animated preview of that moment.
- **Filters and overview.** Category chips, a camera menu and a 24-hour strip you can tap,
  drag or step through with the arrow keys.
- **Context bands.** Shade the times you were away, or the night, on the strip and the rows,
  and show only the events inside them with one tap.
- **Earlier days.** Step back a day at a time with ‹ and ›, and jump back to today.
- **Mark reviewed.** Mark one Frigate review, or all visible ones, as reviewed.
- **Deep links.** `?reel=<id>` opens an event, so a notification can link straight to the
  clip.
- **Visual editor** for the common options; everything else in YAML.
- **English and Norwegian (bokmål)**, following your Home Assistant language.

## Screenshots

| Details | Phone, dark theme |
|---|---|
| <img src="docs/details.png" alt="An opened event with its image and description, and an expanded door burst showing who unlocked and locked" width="380"> | <img src="docs/mobile-dark.png" alt="The timeline at phone width in a dark theme" width="300"> |

Tap a camera row to play the exact clip; tap a door row to see each step and who did it.

## What it needs

The card is frontend only. It uses what Home Assistant already exposes, and every
integration beyond core is optional:

| Source | Needs | Adds |
|---|---|---|
| Entities | Home Assistant only (logbook and history) | Door, lock, presence and other state changes |
| Frigate | The [Frigate integration](https://github.com/blakeblackshear/frigate-hass-integration) | Review items, animated previews, exact clips, mark reviewed |
| Event Reel | The [Event Reel integration](https://github.com/oddhus/event-reel) and an AI Task in Home Assistant | AI titles and descriptions for Nest doorbells and any camera, with the AI you already use (a local Ollama model, for example) |
| LLM Vision | [LLM Vision](https://github.com/valentinfrlch/ha-llmvision) with the timeline enabled | AI titles and descriptions |
| Nest | The Nest integration (core) | Doorbell clips for Event Reel and LLM Vision doorbell events; with `nest: { events: true }`, rings, people and motion as rows |

Frigate 0.17 and newer can also write AI summaries of its own reviews (`review.genai` in
the Frigate config). The card shows them on the Frigate rows without anything else. When
Frigate rates a review as threat level 1 or 2, the row shows a "Suspicious" or "Security
concern" badge, and the detail lists the concerns the model saw.

For AI descriptions you need one of these, not all. Event Reel is the companion
integration: it describes Nest doorbell clips, which a snapshot can't, and cameras outside
Frigate, and keeps the descriptions for the card and your automations.

The card detects what is installed. Sources you haven't configured and don't have are
skipped quietly. A source you configured explicitly shows a warning chip if it's missing.

## Installation

You need Home Assistant 2024.11 or newer.

### With HACS (recommended)

1. Make sure [HACS](https://hacs.xyz) is installed.
2. In HACS, search for **Event Reel Card** and open it. Or click the button below. It
   opens HACS on your own Home Assistant with this repository selected:

   [![Open in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=oddhus&repository=event-reel-card&category=plugin)

   If the search doesn't find it, add it by hand: in HACS, open the menu (⋮) →
   **Custom repositories**, enter `https://github.com/oddhus/event-reel-card`, choose the
   type **Dashboard** and click **Add**. Then search for **Event Reel Card** again.
3. Click **Download**, and pick the latest version.
4. Reload the browser (or, in the Companion app, **Settings → Companion app → Reset
   frontend cache**). HACS adds the dashboard resource for you.
5. Add the card: edit a dashboard, **Add card**, search for **Event Reel**. The card
   suggests your locks, door sensors and people; adjust them in the editor.

HACS tells you when a new version is out; updating is one click.

### Manual

1. Download `event-reel-card.js` from the
   [latest release](https://github.com/oddhus/event-reel-card/releases/latest).
2. Copy it to `config/www/event-reel-card.js` (create the `www` folder if needed).
3. Add a dashboard resource: **Settings → Dashboards → ⋮ → Resources → Add resource**,
   URL `/local/event-reel-card.js?v=0.10.1`, type **JavaScript module**.
4. Reload the browser and add the card as above.

When you update by hand, change the `?v=` part of the resource URL too; `/local/` files
are cached for a long time.

## Configuration

The smallest useful card:

```yaml
type: custom:event-reel-card
entities:
  - lock.front_door
  - binary_sensor.front_door
  - person.alex
```

Frigate, Event Reel and LLM Vision are picked up automatically when they're installed.

A fuller example:

```yaml
type: custom:event-reel-card
title: Today
range: 24h
language: auto
entities:
  - entity: lock.front_door
    name: Front door
    actor_attribute: changed_by    # show who locked it, from the lock's attribute
  - entity: binary_sensor.front_door
    name: Front door
    states: { "on": Opened, "off": Closed }
  - person.alex
  - person.sam
llmvision:
  non_camera: false                # see "Running next to an automation" below
frigate:
  show_unmatched: true
  severity: [alert, detection]
camera_aliases:
  camera.backyard_reolink: camera.backyard
cameras:
  camera.entrance: { clip: auto }  # or `preview` to skip the full-quality stream
```

### Options

| Option | Default | Description |
|---|---|---|
| `title` | none | Card title. |
| `range` | `24h` | `24h` (rolling), `today`, or a number of hours such as `12h`. |
| `density` | `compact` | `compact` or `comfortable` (bigger previews, two-line descriptions; on a phone, or in a card up to 400 px wide, the previews stay compact-size). |
| `preview` | `visible` | Animated previews: `visible`, `hover`, `still` or `off`. |
| `language` | `auto` | `auto` (your HA language), `en` or `nb`. |
| `max_events` | `200` | Most events to show, counted after the filters. A note under the list says how many older ones are hidden. |
| `refresh_interval` | `60` | Seconds between refreshes while the card is visible. |
| `filters` | `true` | Show the category chips, the camera menu, the context band chips, and the "Unreviewed" and "Nobody home" chips (the latter with `presence` on). Starting filters still apply when hidden. |
| `default_filters.cameras` | all | List of camera entity IDs. Use the canonical camera when you have aliases. |
| `default_filters.categories` | all | List of categories, such as `[person, doorbell, package]`. |
| `default_filters.unreviewed` | `false` | Start with only Frigate events that can be marked reviewed. |
| `layout.thumbnail_size` | `auto` | Follow density, or choose `small` or `large`. |
| `layout.description_lines` | from density | 0–10 lines in collapsed rows. Compact defaults to 0 and comfortable to 2. |
| `layout.show_camera_name` | `true` | Show the camera in row metadata. Titles are unchanged. |
| `layout.show_relative_time` | `false` | Add the age of an event to row metadata. |
| `layout.max_height` | none | Limit the scrolling list to this many pixels (minimum 120). The toolbar stays outside the list. |
| `day_strip` | `true` | Show the 24-hour strip. |
| `day_navigation` | `true` | Show the ‹ › buttons for earlier days. A past day runs from midnight to midnight. How far back it finds events depends on how long each source keeps them; the recorder keeps 10 days by default. |
| `entities` | none | Entities whose state changes appear. An item is an entity id or an object with `entity`, `name`, `icon`, `category`, `states` (labels per state), `only_states`, `actor_attribute` and `camera`. See [Doors next to a camera](#doors-next-to-a-camera). |
| `llmvision` | auto | `true`, `false`, or an object with `non_camera` (default `true`), `categories` and `enabled`. |
| `frigate` | auto | `true`, `false`, or an object with `cameras` (`auto` or a list), `severity` (default `[alert, detection]`), `show_unmatched` (default `true`), `hide_unconfirmed` (default `false`), `clip_padding` (default `[10, 20]` seconds: the clip around a review, and the clip and preview around an AI event without one) and `enabled`. |
| `search` | `false` | Show a search button in the day navigation bar when Event Reel is available. See [Search history](#search-history). |
| `event_reel` | auto | `true` or `false`: AI descriptions from the Event Reel integration. |
| `nest` | auto | `true`, `false`, or an object with `events` (default `false`) and `enabled`. Used for doorbell clips; `events: true` also shows the Nest cameras' events as rows. See [Nest events](#nest-events). |
| `camera_aliases` | none | Maps another camera entity (or an LLM Vision camera name) to a canonical camera, e.g. a Reolink entity to the Frigate camera of the same device. Applies to Event Reel events too. |
| `cameras` | none | Per camera entity: `name`, and `clip: auto` or `preview`. |
| `grouping.window` | `120` | Seconds between events that still group into one row. |
| `merge.before` / `merge.after` | `15` / `30` | How far (seconds) an AI event may lie before the start or after the end of a Frigate review and still be merged with it. |
| `context` | none | Up to four periods to highlight, such as away mode or night. An item is an entity id (in the state `on`) or an object with `entity`, `state` (a state or a list, default `on`), `label` and `color`. See [Context bands](#context-bands). |
| `presence` | off | `true` shows who was home at each row, from every `person` entity, and flags rows while nobody was. A list of entity ids, or objects with `entity` and `name`, picks the people. See [Who was home](#who-was-home). |

`enabled: false` inside a provider object switches it off but keeps its options; the visual
editor writes that.

### Search history

Enable **Search Event Reel history** under Sources in the visual editor, or set
`search: true` with day navigation on. Open the magnifying glass to search the last
24 hours, 7, 14 or 30 days of events stored by the Event Reel integration. The default
is 7 days. The results exclude events available only from other providers.

Search matches all words, ignoring case, across titles, descriptions, camera names,
categories and labels. Narrow the results by camera, category, analysis outcome or source.
The search filters are independent of the timeline chips. Selecting a result clears those
chips and opens its timeline row, including any matching clip.

Each period loads at most 5,000 of the newest events you can read, subject to retention.
The card indicates when it reaches that limit. Typing filters the results locally. Close
and reopen search to refresh them. The card makes no history search request when closed.

In event details, Event Reel rows show their source and analysis outcome when provided.
Each merged description keeps its own analysis details. The primary description’s
AI-selected key frame takes priority among stills.
Animated previews and clip playback keep their usual behavior.

### A card for the entrance

```yaml
type: custom:event-reel-card
title: Entrance
default_filters:
  cameras: [camera.entrance]
  categories: [person, doorbell, package]
layout:
  thumbnail_size: large
  description_lines: 3
  show_camera_name: false
  show_relative_time: true
  max_height: 600
```

The visual editor includes **Row layout**, **Starting filters** and **Limits and timing**.
Changes to filters on the dashboard last until you reload the card. A direct event link
clears them to show its target. Filters control display only. Category chips keep a matching
group together. **Unreviewed** narrows it to individual matching Frigate reviews.

### Context bands

Mark the times when something was true, such as nobody home or the dark hours. The strip
shades those periods, rows inside one get an edge in its color, and a chip per band shows
only the events inside it: "what happened while we were away" is one tap.

```yaml
context:
  - entity: input_boolean.away   # on = away
    label: Away
  - entity: sun.sun
    state: below_horizon
    label: Dark
```

Any entity works, for example an alarm panel (`state: [armed_away, armed_vacation]`), a
schedule helper, or `zone.home` with `state: "0"` (nobody home). `color` takes a Home
Assistant color name (`red`, `indigo`, `amber`, `teal`…) or any CSS color; by default, and for a value
that isn't a color, the bands are indigo, amber, teal and pink in order. Where bands overlap, a row takes the color of the
first one listed. The card reads the periods from the recorder's history, so earlier days
work as far back as it keeps data (10 days by default). Short blips under 5 minutes, and
`unavailable` while Home Assistant restarts, don't split a period. Context bands are set in
YAML; the visual editor keeps them.

### Who was home

With `presence: true`, each row shows the initials of the people who were home when it
happened (hover for their names), and a crossed-out house when nobody was. It reads every
`person` entity's history, so it works for past days too. To pick the people, or to use a
device tracker, list them:

```yaml
presence:
  - person.alex
  - entity: device_tracker.sam_phone
    name: Sam
```

A person counts as home in the state `home`. Phones report leaving and arriving late, so
the first and last 10 minutes of an empty house aren't flagged: the door you lock on your
way out, or unlock coming home before your phone has caught up, stays unmarked. That holds
at the end of a past day too. Coming and going (any presence event) is never flagged.
Someone whose state isn't known yet isn't assumed away, so the card can't say "nobody
home" before it knows where everyone is. With `presence: true`, a person with no known
state in the range or the 10 minutes around it (a person with no tracker, say) is left
out; list the people instead to keep someone like that counted as possibly home (an id
that doesn't exist is ignored). A row shows up to three initials, or two and
a count when more people were home. The visual editor has a switch for `presence: true`,
and keeps a list written in YAML.

### Doors next to a camera

Give a door or lock the camera that watches it, and its changes join that camera's row
instead of taking a row of their own: "Person arrives home" gets a line with "Front door:
Unlocked · Open · Closed · Locked" under it, and opening the row lists each change with who
made it.

```yaml
entities:
  - entity: lock.front_door
    actor_attribute: changed_by
    camera: camera.entrance
  - entity: binary_sensor.front_door
    camera: camera.entrance
```

Each change joins the row of that camera nearest to it, when it lies within
`grouping.window` (120 s by default) of the camera's event, or during a review still
running. Changes with no row of their camera that near keep rows of their own, grouped as
before; a door without `camera` never pulls another door's changes off a camera row. The
Doors and Locks chips still find a row by its attached changes, and a filter that narrows
a camera group keeps only the changes that joined the events it still shows. `camera` takes a
camera entity id, or a name from `camera_aliases`, and is YAML only; the visual editor
keeps it. Presence changes (`person`, `device_tracker`) always keep rows of their own.

### Nest events

Without Frigate, a Nest camera's own events can be the rows:

```yaml
nest:
  events: true
```

Each ring, person and motion event of a Nest camera or doorbell becomes a row with its clip.
Events of one Nest session (two presses of the bell, say) are one row, and the person seen
before a ring joins the ring in the camera's group. AI text from Event Reel or LLM Vision
about a Nest clip becomes that row's title and description. The card reads the history of
the Nest `event` entities, so the rows go back as far as the recorder keeps history
(10 days by default). A new card from the card picker has it on when Nest is installed and
Frigate is not; the editor has a switch for it under Sources.

### Running next to an automation

If an automation already copies door, lock or presence changes into the LLM Vision
timeline with `llmvision.create_event`, list those entities under `entities:` and set
`llmvision: { non_camera: false }`. Otherwise each change shows twice.

## Register your own events

From easiest to most powerful:

1. **Add the entity to `entities:`.** Every state change shows up, with no automation.
2. **`logbook.log`** from any automation, for an entity listed under `entities:`. The entry
   appears with your name and message. It's kept as long as the recorder keeps data
   (10 days by default).

   ```yaml
   action: logbook.log
   data:
     entity_id: binary_sensor.mailbox
     name: Mailbox
     message: Post arrived
   ```

3. **`event_reel.add_event`**, with the Event Reel integration. The event is kept for the
   integration's retention (30 days by default), with an image if you give one, and it
   joins the camera's Frigate clip when you name the camera.

   ```yaml
   action: event_reel.add_event
   data:
     title: Package delivered
     description: A package was left by the door.
     camera: camera.entrance
     category: package
   ```

4. **`llmvision.create_event`**, which is stored permanently in the LLM Vision timeline.
   It shows as long as `llmvision.non_camera` is `true` (the default).

## Deep links

Add `?reel=<id>` to the dashboard URL to open one event. `<id>` can be a Frigate review id,
an Event Reel event id or an LLM Vision event uid. For example, a notification for a Frigate review:

```yaml
action: notify.mobile_app_phone
data:
  title: Someone at the door
  message: Tap to watch the clip
  data:
    url: "/dashboard-home/today?reel={{ trigger.payload_json['after']['id'] }}"
    clickAction: "/dashboard-home/today?reel={{ trigger.payload_json['after']['id'] }}"
```

(with an MQTT trigger on `frigate/reviews`). If the event isn't in the card's time range,
the card says so.

## Troubleshooting

**"Full quality uses H.265 …"** Some cameras record H.265 (HEVC), which not every browser
can play. The card then shows Frigate's low-resolution preview and offers the download.
Set `cameras: { camera.x: { clip: preview } }` to skip the attempt for a camera.

**"The recording has been deleted."** The clip is older than your Frigate recording
retention.

**"Frigate has no recording of this moment."** An AI event that no Frigate review covers
plays the recording around it, and Frigate kept none for that time: it is older than your
retention, or Frigate records only alerts and detections for that camera.

**No animated previews, only stills.** A review's preview comes through the Frigate
integration's notification proxy. If you disabled that option in the integration, the card
falls back to still images. The preview of an AI event without a review needs the Frigate
integration 5.16.0 or newer, and shows up about half a minute after the moment, once its
span has passed.

**A doorbell event has no clip.** Doorbell clips need the Nest integration, and a Nest
camera that records clips (older models only take pictures). Event Reel links the clip
for you. An LLM Vision event must have been created from the Nest attachment
(`video_analyzer` on `trigger.event.data.attachment.video`).

**The card didn't change after an update.** Bump the `?v=` on the resource URL (manual
installs), or reload the frontend cache. In the Companion app: **Settings → Companion
app → Reset frontend cache**.

**Clips take a few seconds to start.** Full-quality 4K segments are large. The card loops
the preview until the clip plays.

## Development

```bash
npm install
npm run dev     # dev harness with a mock hass at http://localhost:5173
npm test
npm run test:ui # browser smoke tests (once: npx playwright install chromium)
npm run lint
npm run build   # dist/event-reel-card.js
```

The dev harness uses generated example data. With `FRIGATE_URL` in `.env.local` and
`?live=1`, it plays real Frigate media through a dev proxy. See [PLAN.md](PLAN.md) §7.

## Contributing

Contributions are welcome, including ones written with AI coding agents. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR; agents follow
[AGENTS.md](AGENTS.md).

## Privacy

The card runs in your browser and talks only to your own Home Assistant. Media URLs are
signed by Home Assistant and expire.

## License

MIT. The built `event-reel-card.js` also contains code from Lit (BSD-3-Clause), hls.js
(Apache-2.0) and the packages hls.js includes. Their license texts are at the top of that
file.
