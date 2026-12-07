// Frigate media for AI moments that no review covers (PLAN.md §3.5, step 6): an AI event on
// a Frigate camera gets the recording around its moment as its clip, and, where the
// integration serves them, an animated preview of the same span. Pure.

import { frigateMedia } from "./media";
import { AI_PROVIDERS } from "./merge";
import type { FrigateRef, ReelEvent } from "../types";

export type RecordedOptions = {
  /** The Frigate camera behind a camera key, if it has one. */
  frigateOf: (camera: string) => Omit<FrigateRef, "reviewId"> | undefined;
  /** Seconds before and after the moment, as for review clips (`frigate.clip_padding`). */
  padding: [number, number];
  now: number;
  /** Whether the Frigate integration serves time-range previews (5.16.0 and later). */
  previews: boolean;
};

/**
 * Seconds a preview's end must lie in the past. Frigate builds a preview from the frames it
 * has when asked and lets the browser keep it for days, so asking early keeps it cut short.
 */
export const PREVIEW_SETTLE = 10;

/**
 * Gives each AI event on a Frigate camera that has no media of its own a `frigate` reference
 * without a review id, so the player streams the recording around it, and a time-range
 * preview once that span has passed. A missing recording shows in the player as such.
 */
export function withRecordedMedia(events: ReelEvent[], opts: RecordedOptions): ReelEvent[] {
  return events.map((e) => {
    if (!AI_PROVIDERS.includes(e.provider) || !e.camera) return e;
    if (e.frigate || e.clip || e.nestToken) return e;
    const ref = opts.frigateOf(e.camera);
    if (!ref) return e;
    const start = e.start - opts.padding[0];
    const end = (e.end ?? e.start) + opts.padding[1];
    const preview =
      opts.previews && end <= opts.now - PREVIEW_SETTLE
        ? [...(e.preview ?? []), frigateMedia.rangePreview(ref, start, end)]
        : e.preview;
    return { ...e, frigate: { ...ref }, ...(preview ? { preview } : {}) };
  });
}

/**
 * When the next preview `withRecordedMedia` held back may be asked for (epoch seconds), so
 * the card can run it again then rather than wait for the next refresh. Undefined when
 * none is waiting.
 */
export function nextPreviewDue(events: ReelEvent[], opts: RecordedOptions): number | undefined {
  if (!opts.previews) return undefined;
  let due: number | undefined;
  for (const e of events) {
    if (!AI_PROVIDERS.includes(e.provider) || !e.camera || !e.frigate) continue;
    if (e.frigate.reviewId) continue; // a review's preview comes from the review route
    const at = (e.end ?? e.start) + opts.padding[1] + PREVIEW_SETTLE;
    if (at > opts.now && (due === undefined || at < due)) due = at;
  }
  return due;
}
