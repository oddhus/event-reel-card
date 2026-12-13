import { css } from "lit";

export const styles = css`
  :host {
    display: block;
    container-type: inline-size;
    --reel-time-width: 44px;
    --reel-slot-width: 64px;
    --reel-thumb-height: 36px;
    --reel-row-camera: 44px;
    --reel-row-plain: 32px;
  }
  .list.comfortable {
    --reel-slot-width: 112px;
    --reel-thumb-height: 63px;
    --reel-row-camera: 72px;
    --reel-row-plain: 40px;
  }
  .list.small {
    --reel-slot-width: 64px;
    --reel-thumb-height: 36px;
    --reel-row-camera: 44px;
  }
  .list.large {
    --reel-slot-width: 112px;
    --reel-thumb-height: 63px;
    --reel-row-camera: 72px;
  }
  .list.bounded {
    box-sizing: border-box;
    max-height: var(--reel-height);
    overflow-y: auto;
    scroll-padding-top: 2em;
  }
  .bounded .sep {
    top: 0;
  }
  ha-card {
    overflow: visible;
  }
  .list {
    padding: 4px 0 8px;
  }
  .empty {
    padding: 24px 16px;
    color: var(--secondary-text-color);
    text-align: center;
  }
  .capped {
    margin: 0;
    padding: 0 16px 12px;
    font-size: 0.85em;
    color: var(--secondary-text-color);
    text-align: center;
  }

  .warnings {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 16px 0;
  }
  .warning {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.8em;
    padding: 2px 8px;
    border-radius: 12px;
    color: var(--warning-color, #ffa600);
    border: 1px solid currentColor;
    --mdc-icon-size: 14px;
  }

  .archive {
    padding: 10px 16px;
    border-bottom: 1px solid var(--divider-color);
  }
  .archive-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .archive-fields input,
  .archive-fields select {
    flex: 1 1 9em;
    min-width: 0;
    border: 1px solid var(--divider-color);
    border-radius: 8px;
    padding: 8px;
    color: var(--primary-text-color);
    background: var(--card-background-color);
    font: inherit;
    font-size: 0.9em;
  }
  .archive-fields input {
    flex-basis: 100%;
  }
  .archive-info,
  .archive-result span {
    color: var(--secondary-text-color);
    font-size: 0.88em;
    overflow-wrap: anywhere;
  }
  .archive-info {
    padding: 10px 0 4px;
  }
  .archive-results {
    max-height: min(44vh, 420px);
    overflow-y: auto;
  }
  .archive-result {
    display: grid;
    width: 100%;
    gap: 3px;
    padding: 10px 6px;
    background: transparent;
    font: inherit;
    color: var(--primary-text-color);
    border: 0;
    border-top: 1px solid var(--divider-color);
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .archive-result:hover {
    background: var(--secondary-background-color);
  }
  .archive :focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  .search-toggle[aria-expanded="true"] {
    color: var(--primary-color);
  }
  .daynav {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px 8px 0 16px;
  }
  .daylabel {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }
  .daynav .today {
    margin-right: 8px;
    font-size: 0.85em;
  }
  .navbtn {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    cursor: pointer;
    color: var(--primary-text-color);
    --mdc-icon-size: 22px;
  }
  .navbtn:hover {
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
  }
  .navbtn:disabled {
    opacity: 0.38;
    cursor: default;
    background: none;
  }
  .navbtn:focus-visible {
    outline: 2px solid var(--primary-color);
  }

  .sticky {
    position: sticky;
    top: var(--header-height, 0px);
    z-index: 2;
    padding-bottom: 2px;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    border-radius: var(--ha-card-border-radius, 12px) var(--ha-card-border-radius, 12px) 0 0;
  }
  .row.hl {
    background: color-mix(in srgb, var(--primary-color) 14%, transparent);
  }
  .sep {
    position: sticky;
    top: calc(var(--header-height, 0px) + var(--reel-sticky-height, 0px));
    z-index: 1;
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 6px 16px 2px;
    font-size: 0.75em;
    font-weight: 500;
    letter-spacing: 0.02em;
    color: var(--secondary-text-color);
    background: var(--ha-card-background, var(--card-background-color, #fff));
  }
  .sep .day {
    color: var(--primary-text-color);
  }

  .row {
    all: unset;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: var(--reel-time-width) var(--reel-slot-width) minmax(0, 1fr) auto 10px;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 4px 12px 4px 16px;
    cursor: pointer;
    color: var(--primary-text-color);
    -webkit-tap-highlight-color: transparent;
  }
  /* Inside a context band (§5.6): an inset edge in its color, so the layout doesn't shift. */
  .row.inband {
    box-shadow: inset 3px 0 0 var(--band);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .swatch {
    flex: none;
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: var(--c);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding: 2px 16px 0;
    font-size: 0.75em;
    color: var(--secondary-text-color);
  }
  .legend > span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .row.camera {
    min-height: var(--reel-row-camera);
  }
  .row.plain {
    min-height: var(--reel-row-plain);
  }
  .row:hover {
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
  }
  .row:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  .row[aria-expanded="true"] {
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
  }

  .time {
    font-variant-numeric: tabular-nums;
    font-size: 0.85em;
    color: var(--secondary-text-color);
  }
  .slot {
    display: flex;
    align-items: center;
  }
  .thumb {
    width: var(--reel-slot-width);
    height: var(--reel-thumb-height);
  }
  .disc {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: var(--c);
    background: color-mix(in srgb, var(--c) 18%, transparent);
    --mdc-icon-size: 18px;
  }
  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  /* A long title wraps rather than being cut after a few words: up to 2 lines for an
     event, 3 for a door's chain of changes. A short title stays one line, so a row only
     grows when its title needs the room, and an opened row shows the whole title. */
  .title {
    overflow: hidden;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-size: 0.95em;
  }
  .row.burst .title {
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .row[aria-expanded="true"] .title {
    display: block;
    -webkit-line-clamp: unset;
    line-clamp: none;
  }
  .state {
    color: var(--secondary-text-color);
  }
  /* Door or lock changes attached to a camera row (§5.3): one line under the title. */
  .chain {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: 0.8em;
    color: var(--secondary-text-color);
    --mdc-icon-size: 14px;
  }
  .chain ha-icon {
    flex: none;
  }
  .chain > span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .badge {
    display: inline-block;
    margin-right: 6px;
    padding: 0 6px;
    border-radius: 8px;
    font-size: 0.8em;
    font-weight: 500;
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.15));
  }
  /* The theme's text colour is mixed in so the label stays readable in light and dark themes. */
  .badge.threat-1 {
    color: color-mix(
      in srgb,
      var(--warning-color, #ffa600) 35%,
      var(--primary-text-color, #212121)
    );
    background: color-mix(in srgb, var(--warning-color, #ffa600) 18%, transparent);
  }
  .badge.threat-2 {
    color: color-mix(in srgb, var(--error-color, #db4437) 50%, var(--primary-text-color, #212121));
    background: color-mix(in srgb, var(--error-color, #db4437) 18%, transparent);
  }
  /* Who was home (§5.10): a column of initials, or a crossed house, before the dot. */
  .row.presence {
    grid-template-columns:
      var(--reel-time-width) var(--reel-slot-width) minmax(0, 1fr) auto minmax(3.4em, auto)
      10px;
  }
  .home {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }
  .home .nobody {
    display: inline-flex;
    flex: none;
    width: 18px;
    height: 18px;
    --mdc-icon-size: 18px;
    color: var(--warning-color, #ffa600);
  }
  .who {
    display: inline-flex;
  }
  .initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.6em;
    height: 1.6em;
    padding: 0 0.2em;
    box-sizing: border-box;
    border-radius: 0.8em;
    border: 1px solid var(--ha-card-background, var(--card-background-color, #fff));
    font-size: 0.7em;
    font-weight: 500;
    color: var(--primary-text-color);
    background: color-mix(
      in srgb,
      var(--primary-color) 22%,
      var(--ha-card-background, var(--card-background-color, #fff))
    );
  }
  .initial + .initial {
    margin-left: -0.35em;
  }
  .desc {
    display: -webkit-box;
    -webkit-line-clamp: var(--reel-lines, 2);
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 0.85em;
    color: var(--secondary-text-color);
  }
  .sub {
    display: none;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 0.8em;
    color: var(--secondary-text-color);
  }
  .meta {
    max-width: 14em;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 0.8em;
    color: var(--secondary-text-color);
    text-align: right;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--primary-color);
  }

  .sub .badge {
    font-size: 1em;
  }

  /* On a phone, or in any card up to 400 px, comfortable keeps its description line and row
     height but takes compact's thumbnail, which leaves the title column room. Between 400
     and 480 px the card's width can't tell a large phone from a sections view column on a
     desktop, so the screen decides: the desktop column keeps the big preview. */
  @media (max-width: 600px) {
    .list.comfortable.auto {
      --reel-slot-width: 64px;
      --reel-thumb-height: 36px;
    }
  }
  @container (max-width: 400px) {
    .list.comfortable.auto {
      --reel-slot-width: 64px;
      --reel-thumb-height: 36px;
    }
  }

  /* A card up to 600 px wide: the camera, duration and actor go to a line under the title,
     instead of a column on the right, and the threat badge with them. With that column, a
     card of 481–600 px left the title under 130 px (80 px in comfortable with presence). */
  @container (max-width: 600px) {
    /* The camera menu is an icon until a camera is picked, so the chips get the room. The
       select lies over the icon, invisible, and opens as usual. */
    .camwrap:not(.picked) {
      box-sizing: border-box;
      width: 34px;
      height: 28px;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--divider-color);
      border-radius: 14px;
      color: var(--primary-text-color);
      --mdc-icon-size: 16px;
    }
    .camwrap:not(.picked) ha-icon {
      display: inline-flex;
    }
    .camwrap:not(.picked) .camsel {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      padding: 0;
      opacity: 0;
      cursor: pointer;
    }
    .camwrap:not(.picked):has(.camsel:focus-visible) {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    /* Without :has() (Firefox ESR 115), any focus shows the ring. */
    @supports not selector(:has(*)) {
      .camwrap:not(.picked):focus-within {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
    }
    .row {
      gap: 8px;
      padding: 4px 10px 4px 12px;
      grid-template-columns: 40px var(--reel-slot-width) minmax(0, 1fr) 0 8px;
    }
    .row.presence {
      /* .meta is hidden here, so it takes no track. */
      grid-template-columns: 40px var(--reel-slot-width) minmax(0, 1fr) minmax(2.4em, auto) 8px;
    }
    .meta {
      display: none;
    }
    .sub {
      display: block;
    }
    /* A narrow row shows the chain on up to three lines, as a burst row does. */
    .chain > span {
      white-space: normal;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      line-clamp: 3;
    }
    /* The threat badge moves to the camera/duration line, so the title stays readable. */
    .title .badge.threat-1,
    .title .badge.threat-2 {
      display: none;
    }
  }

  .children {
    margin-left: 24px;
    border-left: 2px solid var(--divider-color);
  }

  .steps {
    padding: 2px 16px 8px calc(16px + var(--reel-time-width) + 10px);
  }
  .step {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;
    font-size: 0.85em;
    --mdc-icon-size: 16px;
  }
  .step.highlight {
    border-radius: 4px;
    background: color-mix(in srgb, var(--primary-color) 14%, transparent);
  }
  .step .time {
    width: 5em;
  }
  .muted {
    color: var(--secondary-text-color);
  }

  .detail {
    padding: 8px 16px 12px;
  }
  .detail .still {
    aspect-ratio: 16 / 9;
    width: 100%;
    border-radius: 8px;
  }
  .detail .desc {
    display: block;
    -webkit-line-clamp: unset;
    margin: 8px 0 0;
    font-size: 0.9em;
    color: var(--primary-text-color);
  }
  .extra {
    margin-top: 8px;
    font-size: 0.85em;
  }
  .extra .label,
  .concerns .label {
    color: var(--secondary-text-color);
    font-size: 0.85em;
  }
  .concerns {
    align-items: center;
  }
  .extra p {
    margin: 4px 0;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .chip {
    font-size: 0.75em;
    padding: 2px 8px;
    border-radius: 10px;
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.15));
    color: var(--secondary-text-color);
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .actions .spacer {
    flex: 1;
  }
  .actions button {
    font: inherit;
    font-size: 0.85em;
    padding: 4px 12px;
    border-radius: 16px;
    border: 1px solid var(--divider-color);
    background: none;
    color: var(--primary-text-color);
    cursor: pointer;
  }
  .actions button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px 0;
  }
  .chipbar {
    display: flex;
    gap: 6px;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
    /* A chip reached with Tab stops clear of the edge fade. */
    scroll-padding-inline: 28px;
  }
  .chipbar::-webkit-scrollbar {
    display: none;
  }
  .fchip,
  .camsel,
  .markall {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 10px;
    border-radius: 14px;
    border: 1px solid var(--divider-color);
    background: none;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.8em;
    cursor: pointer;
    --mdc-icon-size: 16px;
  }
  .fchip ha-icon {
    color: var(--c);
  }
  .fchip .n,
  .markall .n {
    color: var(--secondary-text-color);
    font-variant-numeric: tabular-nums;
  }
  .fchip[aria-pressed="true"] {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 16%, transparent);
  }
  .camsel {
    padding-right: 6px;
  }
  .camwrap {
    position: relative;
    flex: none;
    display: inline-flex;
  }
  .camwrap ha-icon {
    display: none;
  }
  /* More chips out of view: fade the bar's edge on that side, so it reads as scrollable. */
  .chipbar.more-right {
    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
    mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
  }
  .chipbar.more-left {
    -webkit-mask-image: linear-gradient(to left, #000 calc(100% - 28px), transparent);
    mask-image: linear-gradient(to left, #000 calc(100% - 28px), transparent);
  }
  .chipbar.more-left.more-right {
    -webkit-mask-image: linear-gradient(
      to right,
      transparent,
      #000 28px,
      #000 calc(100% - 28px),
      transparent
    );
    mask-image: linear-gradient(
      to right,
      transparent,
      #000 28px,
      #000 calc(100% - 28px),
      transparent
    );
  }
  .markall {
    color: var(--primary-color);
  }
  .fchip:focus-visible,
  .camsel:focus-visible,
  .markall:focus-visible,
  .linkish:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  .notice {
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: space-between;
    margin: 8px 16px 0;
    padding: 6px 10px;
    border-radius: 8px;
    font-size: 0.85em;
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.12));
  }
  .empty .muted {
    margin-top: 4px;
    font-size: 0.85em;
  }
  .empty a {
    color: var(--primary-color);
  }
  .empty a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
  .linkish {
    all: unset;
    cursor: pointer;
    color: var(--primary-color);
  }
  .item.highlight > .row,
  .item.highlight > .row + .detail {
    background: color-mix(in srgb, var(--primary-color) 14%, transparent);
    transition: background 0.3s;
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
    }
  }
`;
