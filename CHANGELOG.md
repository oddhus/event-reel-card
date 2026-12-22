# Changelog

All notable changes to this project are documented here. The project uses
[Semantic Versioning](https://semver.org/).

## Unreleased

### Fixed

- A Nest doorbell row whose AI analysis failed no longer repeats its own title under "Also
  described". The row shows "Analysis failed" itself, as it did before 0.10.1.

## [0.10.1] - 2026-12-22

### Fixed

- A failed AI analysis no longer hides a good description of the same moment. The row takes
  its title and description from the first AI text that has any, and the failed attempt is
  listed in the detail. When every AI text failed, Frigate's own title stays with its summary
  instead of being replaced by a general one such as "Person at Entrance".

## [0.10.0] - 2026-12-13

### Added

- Optional Event Reel history search across up to 30 days, with camera, category, source
  and analysis filters. Pick a match to open its timeline row.
- Event details show the Event Reel source, analysis status and selected frame when available.
  The primary description's AI-selected still takes priority over other thumbnails.
- Merged descriptions retain their individual analysis details. Open search results
  stay visible across refreshes on busy days.

## [0.9.0] - 2026-12-13

### Added

- Start a card on selected cameras, categories or unreviewed Frigate events.
- Choose thumbnail size, description lines, camera labels, relative times and list height.
  The editor also exposes refresh, event limits, grouping and merge timing.

### Fixed

- Event Reel's `vehicle`, `animal`, `sound` and `motion` labels are named in Norwegian too,
  in the detail view and in the title of an event the AI didn't describe.

## [0.8.0] - 2026-12-08

### Added

- An AI event on a Frigate camera that no Frigate review covers now plays the recording
  around it (the `frigate.clip_padding` before and after), with ±30 s and Download as on a
  review. With the Frigate integration 5.16.0 or newer its row also shows an animated
  preview of that moment instead of only the key frame. When Frigate kept no recording of
  that time, the player says so ("Frigate has no recording of this moment.") and shows the
  preview, or the key frame. For a couple of minutes after the moment it offers Try again
  instead, since Frigate may not have saved the footage yet.

## [0.7.0] - 2026-11-15

### Added

- Two filter chips: "Unreviewed" shows only Frigate reviews not yet marked reviewed, and
  "Nobody home" (with `presence` on) only the events while nobody was home. Like the band
  chips, they narrow a camera group to the matching events, and combine with the other
  chips.
- `camera:` on a door or lock under `entities` puts its changes on that camera's row:
  "Person arrives home" with "Front door: Unlocked · Open · Closed · Locked" under it,
  instead of two rows. Opening the row lists each change and who made it. Off unless set;
  see the README's "Doors next to a camera".
- `nest: { events: true }` shows Nest rings, people and motion as rows with their clips,
  from the history of the Nest `event` entities, so a home with Nest and no Frigate gets a
  full timeline. AI text about a Nest clip joins its row. Off unless set (a new card has it
  on when Nest is installed and Frigate is not); see the README's "Nest events".

### Changed

- The filter chips fade at the edge where more of them are out of view, so it shows that
  the row scrolls. In a narrow card (up to 600 px wide, such as on a phone or in a sections
  column) the camera menu is an icon until you pick a camera, which leaves the chips more room.

### Fixed

- An open row that a filter chip or the camera menu hides is closed, so switching the filter
  off doesn't open it again and start its clip.
- A Frigate clip whose recording has been deleted ("The recording has been deleted.") no
  longer offers a Download button that can only fail.
- Long titles wrap to a second line (a door's chain of changes to a third) instead of being
  cut off after a few words, which on a phone left little more than the first word or two.
  An opened row shows its whole title. On a phone, or in a card up to 400 px wide,
  comfortable density uses the smaller thumbnail, and in a card up to 600 px wide (such as a
  sections view column) the camera and duration go under the title instead of beside it;
  both give the titles room.

## [0.6.0] - 2026-10-29

### Added

- `presence`: each row shows the initials of the people who were home when it happened,
  and a crossed-out house when nobody was. The first and last 10 minutes of an empty house,
  and the people's own arrivals and departures, aren't flagged. Off by default; the visual
  editor has a switch for it.

## [0.5.0] - 2026-10-23

### Added

- A card with nothing to read from (no entities, and no Frigate, Event Reel or LLM Vision)
  now says so and how to set it up, with a link to the setup guide, instead of looking
  like a quiet day.
- Context bands: `context:` takes up to four entities and states, such as away mode or
  `sun.sun` below the horizon. The day strip shades those periods, rows inside one get an
  edge in its color, and a chip per band shows only the events inside it. YAML only; see
  the README's "Context bands".

### Fixed

- An integration that finishes loading after the card (a cold start, or Home Assistant
  restarting) is picked up at once, Frigate included (found when its cameras get their
  attributes), and the card says "Loading…" until it answers. One that goes away takes its
  rows with it. Before, its events waited for the next refresh, up to a minute, and on a
  past day until you navigated.

## [0.4.1] - 2026-10-21

### Fixed

- A clip that stalls on a slow network no longer counts as a recording the device can't
  play. Before, on Safari and iOS (and for Nest clips), one stall kept that camera on the
  preview with the H.265 message until the page was reloaded. Now the card shows "The
  recording isn't available" with a **Try again** button, and the next clip tries full
  quality again. A camera that has media buffered and still won't play, or whose clips
  stall twice in a row, is still treated as one this device can't play.
- When the browser refuses to autoplay a clip (iOS Low Power Mode, say), the player now
  leaves the clip ready to play with a tap instead of giving up on it.
- A Nest clip that fails to load (Home Assistant answers 404 when the clip is gone) now
  shows "The recording isn't available" with **Try again**, instead of the H.265 message.
- The player no longer stays on "Loading clip…" forever when Home Assistant doesn't answer
  a request to sign or resolve a clip; it gives up after 15 seconds and shows the preview.

## [0.4.0] - 2026-10-17

### Added

- Frigate GenAI threat levels show as a badge on the row: "Suspicious" for level 1 and
  "Security concern" for level 2 (and level 3 from Frigate 0.17). A camera group shows the
  highest level among its events and always lists the flagged events when opened. The
  detail lists the concerns the model saw, and keeps Frigate's summary when an LLM Vision
  or Event Reel description joins the review. `hide_unconfirmed` never hides a flagged
  review.

## [0.3.1] - 2026-10-14

### Fixed

- `max_events` now applies after the category and camera filters. Before, the card kept
  the newest events first and filtered after, so a filter could show too few rows, or
  none, while older matches existed. A note under the list says how many older events
  are hidden, and a deep link to an older event still opens it. Event Reel and LLM Vision
  events are fetched up to 500 (or twice `max_events`) for the filters to search. An open
  camera group shows at most `max_events` events too.
- One malformed review from Frigate no longer stops all Frigate events from loading; the
  card skips it.

## [0.3.0] - 2026-10-13

### Added

- AI descriptions from the new companion integration,
  [Event Reel](https://github.com/oddhus/event-reel). It describes Nest doorbell clips and
  any other camera with the AI Task you already have in Home Assistant, such as a local
  Ollama model. The card finds it on its own; `event_reel: false` (or the switch in the
  editor) turns it off. Its events join Frigate reviews on the same camera like LLM Vision
  events, and a doorbell ring described by both Event Reel and LLM Vision is one row.

### Changed

- Durations are translated: Norwegian shows `1 t 5 min` instead of `1h 5m`.
- Who changed a lock (`actor_attribute`) is looked up only for new changes, in the history
  around them, instead of the whole range with attributes on every refresh.
- The card file starts with the license texts of the code it bundles, as those licenses
  require: Lit, hls.js, and the eventemitter3, url-toolkit and SVTA Common Media Library
  code inside hls.js. Earlier builds left them out. This adds about 15 KB (5 KB gzipped).

### Fixed

- An open clip in a camera group keeps playing when a newer event joins the group. Before,
  the clip started over in a new player.
- A lock that bounces no longer gives a change the actor of the next one: unlocked by Alex,
  locked, unlocked by Sam showed Sam for both unlocks.
- Door, lock and presence rows wait at most 3 seconds for the actor lookup. After that they
  show without it, and the actor appears when the lookup answers; before, a lookup that
  never answered left the rows "unavailable".
- LLM Vision events with a description (from `llmvision.create_event`) keep their own row
  instead of joining a burst of door changes, where the description couldn't be read.
- With the "system" time format in your Home Assistant profile, times follow the clock of
  your device's locale, as Home Assistant does. Before, they followed the language.

## [0.2.1] - 2026-10-11

### Changed

- `entities` given as a single string (`entities: person.alex`) is now a configuration
  error asking for a list. Before, it was read letter by letter.
- The card file is fully minified: about 478 KB instead of 603 KB (151 KB gzipped).

### Fixed

- The visual editor can set the range in hours again (12, 24 or 48 h). Before, only
  "Today" was accepted, and once it was picked the editor couldn't switch back.
- AI events no longer wait for a slow Nest lookup. Doorbell rows show right away and get
  their clip as soon as the lookup answers; before, a Nest lookup that never answered left
  LLM Vision "unavailable" until the page was reloaded. A failed lookup also keeps the
  clips of doorbell events it already knew.
- Arrow keys on the day strip step on from the last picked row, also after a pause. Before,
  they jumped back to the newest row once the highlight faded.
- With reduced motion or data saving, the player shows the still instead of looping the
  preview while the clip loads.
- With `preview: hover`, focusing a row with the keyboard plays its preview, as hovering
  does, and a hovered or focused preview keeps playing when its row gets newer media.
- `range: today` starts at the first moment of the day where daylight saving time skips
  midnight, instead of an hour into the previous evening.
- A camera group's thumbnail no longer shows an older event's image when a slow request
  answers late.

## [0.2.0] - 2026-10-11

### Added

- Buttons for the previous and next day, with a jump back to today. A past day runs from
  midnight to midnight. Turn them off with `day_navigation: false`.

### Fixed

- A slow source no longer holds up the others: each source shows its events as soon as it
  answers. A source that hasn't answered within 20 seconds gets a warning chip and keeps its
  earlier rows, and its answer still shows up if it arrives later. Before, one source that
  never answered left the card stuck on "Loading…".
- An answer that arrives after the configuration changed (for example while you edit the
  card) is dropped, instead of briefly showing data from the old configuration.

## [0.1.0] - 2026-10-10

First release.

### Added

- Timeline from Home Assistant entities (logbook), LLM Vision and Frigate, with optional
  Nest doorbell clips.
- Merging of AI descriptions with Frigate reviews on the same camera, many-to-one.
- Compact rows: bursts of door/lock changes, bounce collapsing, per-person presence
  grouping and camera groups.
- Animated previews (at most six playing) with still and key-frame fallbacks.
- Inline HLS player for the exact clip, with ±30 s widening, download, and fallbacks for
  H.265, missing recordings and stalls.
- Category chips, a camera menu and a 24-hour day strip (pointer and keyboard).
- Mark reviewed, for one or all visible Frigate reviews.
- Deep links with `?reel=<id>`.
- Visual editor that keeps YAML-only options, and a stub config for the card picker.
- English and Norwegian (bokmål).
