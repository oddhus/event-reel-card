import { describe, expect, it } from "vitest";
import { nextPreviewDue, withRecordedMedia } from "../src/core/recorded";
import type { RecordedOptions } from "../src/core/recorded";
import type { ReelEvent } from "../src/types";
import { ev } from "./helpers";

const NOW = 1_800_000_000;
const frigateCams: Record<string, { instance: string; camera: string }> = {
  "camera.entrance": { instance: "frigate", camera: "entrance" },
};
const opts = (extra: Partial<RecordedOptions> = {}): RecordedOptions => ({
  frigateOf: (key) => frigateCams[key],
  padding: [10, 20],
  now: NOW,
  previews: true,
  ...extra,
});

describe("withRecordedMedia", () => {
  it("gives an AI moment on a Frigate camera the recording and a preview of its span", () => {
    const t = NOW - 3600;
    const [out] = withRecordedMedia(
      [ev({ provider: "llmvision", start: t, camera: "camera.entrance", category: "person" })],
      opts(),
    );
    expect(out.frigate).toEqual({ instance: "frigate", camera: "entrance" });
    expect(out.frigate?.reviewId).toBeUndefined();
    expect(out.preview).toEqual([
      {
        kind: "mp4",
        path: `/api/frigate/frigate/preview/entrance/start/${t - 10}/end/${t + 20}`,
      },
    ]);
  });

  it("keeps the AI event's own still and adds the preview after any it had", () => {
    const t = NOW - 3600;
    const still = { kind: "image" as const, path: "/media/llmvision/a.jpg" };
    const own = { kind: "mp4" as const, path: "/local/own.mp4" };
    const [out] = withRecordedMedia(
      [
        ev({
          provider: "event_reel",
          start: t,
          camera: "camera.entrance",
          thumbnail: [still],
          preview: [own],
        }),
      ],
      opts(),
    );
    expect(out.thumbnail).toEqual([still]);
    expect(out.preview?.map((p) => p.path)).toEqual([
      "/local/own.mp4",
      `/api/frigate/frigate/preview/entrance/start/${t - 10}/end/${t + 20}`,
    ]);
  });

  it("leaves rows that already have media, or no Frigate camera, as they were", () => {
    const t = NOW - 3600;
    const review = ev({
      provider: "frigate",
      start: t,
      camera: "camera.entrance",
      frigate: { instance: "frigate", camera: "entrance", reviewId: "r1" },
    });
    const nest = ev({
      provider: "llmvision",
      start: t,
      camera: "camera.entrance",
      clip: { kind: "mp4", path: "media-source://nest/d/tok", resolve: true },
    });
    const nestText = ev({
      provider: "llmvision",
      start: t,
      camera: "camera.entrance",
      nestToken: "tok",
    });
    const otherCam = ev({ provider: "llmvision", start: t, camera: "camera.garden" });
    const noCam = ev({ provider: "llmvision", start: t });
    const door = ev({ provider: "entity", start: t, camera: "camera.entrance" });
    const input = [review, nest, nestText, otherCam, noCam, door];
    const out = withRecordedMedia(input, opts());
    out.forEach((e, i) => expect(e).toBe(input[i]));
  });

  it("waits with the preview until the span ended 10 s ago", () => {
    // The span ends 20 s after the moment (the padding); its preview waits 10 s more.
    const at = (start: number) =>
      withRecordedMedia(
        [ev({ provider: "llmvision", start, camera: "camera.entrance" })],
        opts(),
      )[0];
    const early = at(NOW - 29);
    expect(early.frigate).toEqual({ instance: "frigate", camera: "entrance" });
    expect(early.preview).toBeUndefined();
    expect(at(NOW - 30).preview?.map((p) => p.path)).toEqual([
      `/api/frigate/frigate/preview/entrance/start/${NOW - 40}/end/${NOW - 10}`,
    ]);
  });

  it("skips the preview when the integration doesn't serve it", () => {
    const [old] = withRecordedMedia(
      [ev({ provider: "llmvision", start: NOW - 3600, camera: "camera.entrance" })],
      opts({ previews: false }),
    );
    expect(old.frigate).toEqual({ instance: "frigate", camera: "entrance" });
    expect(old.preview).toBeUndefined();
  });

  it("covers an AI event with an end through to that end", () => {
    const t = NOW - 3600;
    const [out] = withRecordedMedia(
      [ev({ provider: "llmvision", start: t, end: t + 45, camera: "camera.entrance" })],
      opts(),
    );
    expect(out.preview?.[0].path).toBe(
      `/api/frigate/frigate/preview/entrance/start/${t - 10}/end/${t + 65}`,
    );
  });
});

describe("nextPreviewDue", () => {
  const moment = (start: number, extra: Partial<ReelEvent> = {}) =>
    ev({
      provider: "llmvision",
      start,
      camera: "camera.entrance",
      frigate: { instance: "frigate", camera: "entrance" },
      ...extra,
    });

  it("is the earliest time a held-back preview may be asked for: span end + 10 s", () => {
    // Moments 5 s and 15 s ago: their spans end 20 s after them, previews 10 s later.
    expect(nextPreviewDue([moment(NOW - 15), moment(NOW - 5)], opts())).toBe(NOW + 15);
  });

  it("is undefined when nothing waits, or previews aren't served", () => {
    expect(nextPreviewDue([moment(NOW - 3600)], opts())).toBeUndefined();
    expect(nextPreviewDue([moment(NOW - 5)], opts({ previews: false }))).toBeUndefined();
    // A review's preview comes from Frigate's review route, not this one.
    const review = moment(NOW - 5, {
      provider: "frigate",
      frigate: { instance: "frigate", camera: "entrance", reviewId: "r" },
    });
    expect(nextPreviewDue([review], opts())).toBeUndefined();
  });
});
