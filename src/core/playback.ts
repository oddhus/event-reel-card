// What a clip that hasn't started playing means: a stalled network or a decoder that can't
// play the recording (PLAN.md §5.4). Pure, so the rules can be tested without a browser.

/** Give up when nothing has loaded for this long (a 4K segment can take a while). */
export const IDLE_LIMIT_HLS = 25;
export const IDLE_LIMIT_NATIVE = 12;
/** Give up when playback hasn't started after this long, even if data keeps arriving. */
export const START_LIMIT = 45;
/** Seconds buffered ahead that a working decoder would have started playing. */
const BUFFERED_ENOUGH = 3;

// `HTMLMediaElement.readyState` values.
const HAVE_METADATA = 1;
const HAVE_FUTURE_DATA = 3;

/** Where a clip stands in the player (§5.4). */
export type PlayerStatus =
  "loading" | "playing" | "codec" | "deleted" | "no_recording" | "unavailable";

/**
 * Whether the player offers to download the clip it signed. A deleted recording, or a
 * moment Frigate never recorded, has no file to save. A clip that stalled or that the
 * browser can't decode may still download and play in another player, so those keep the
 * offer.
 */
export const offersDownload = (status: PlayerStatus) =>
  status !== "deleted" && status !== "no_recording";

/**
 * Seconds after a clip's end during which Frigate may still be keeping its segments in its
 * cache (it decides whether to keep them when the activity ends), so a 404 isn't final.
 */
export const RECENT_CLIP = 120;

/**
 * What a VOD that answers 404 means. A review's recording existed once, so it was deleted.
 * A moment without a review may never have been recorded (Frigate keeping only alerts and
 * detections, say), unless it is so recent that the footage may still come: then it is
 * unavailable, which offers Try again.
 */
export function missingStatus(
  isReview: boolean,
  clipEnd: number,
  now: number,
): "deleted" | "no_recording" | "unavailable" {
  if (isReview) return "deleted";
  return now - clipEnd < RECENT_CLIP ? "unavailable" : "no_recording";
}

export type StallVerdict = "wait" | "unavailable" | "codec";

export type StallState = {
  /** A native player (Safari's HLS, a plain MP4) rather than hls.js. */
  native: boolean;
  /** Seconds since anything last loaded. */
  idle: number;
  /** Seconds since the load began. */
  elapsed: number;
  /** The video element's `readyState`. */
  readyState: number;
  /** Seconds buffered from the current position on. */
  bufferedAhead: number;
  /** This camera's last clip also stalled after its metadata loaded, and none played since. */
  stalledBefore: boolean;
};

/**
 * A native player that can't decode a recording says nothing (hls.js reports a media error
 * instead). It shows as a stall with media buffered ahead, or as a stall after the metadata
 * loaded that happens again on the same camera before any clip of it plays. Any other
 * timeout is a stall: fall back, but let the next attempt try the full clip again.
 */
export function stallVerdict(s: StallState): StallVerdict {
  const idleLimit = s.native ? IDLE_LIMIT_NATIVE : IDLE_LIMIT_HLS;
  if (s.idle <= idleLimit && s.elapsed <= START_LIMIT) return "wait";
  if (!s.native) return "unavailable";
  if (s.readyState >= HAVE_FUTURE_DATA || s.bufferedAhead >= BUFFERED_ENOUGH) return "codec";
  if (s.readyState >= HAVE_METADATA && s.stalledBefore) return "codec";
  return "unavailable";
}

/** Whether a stall counts as the first strike toward `stalledBefore`. */
export const countsAsStall = (native: boolean, readyState: number) =>
  native && readyState >= HAVE_METADATA;
