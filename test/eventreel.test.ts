import { describe, expect, it, vi } from "vitest";
import { archiveRows, emptyArchiveFilter, searchArchive } from "../src/core/archive";
import { normalizeConfig } from "../src/config";
import { buildCameraRegistry } from "../src/core/cameras";
import { mergeEvents } from "../src/core/merge";
import { configToForm, formToConfig } from "../src/editor-model";
import { getLocalize } from "../src/i18n";
import {
  createEventReelProvider,
  eventReelToEvents,
  latestEventReelBefore,
} from "../src/providers/eventreel";
import type { EventReelMapContext, EventReelRecord } from "../src/providers/eventreel";
import { reviewToEvent } from "../src/providers/frigate";
import type { FrigateReviewMetadata } from "../src/providers/frigate";
import type { HassEntity, HomeAssistant } from "../src/ha-types";
import type { ReelEvent } from "../src/types";
import { ev, iso } from "./helpers";

const state = (entity_id: string, attributes: Record<string, unknown> = {}): HassEntity => ({
  entity_id,
  state: "idle",
  attributes,
  last_changed: "",
  last_updated: "",
});

const cameras = buildCameraRegistry({
  states: {
    "camera.entrance": state("camera.entrance", {
      friendly_name: "Entrance",
      client_id: "frigate",
      camera_name: "entrance",
    }),
    "camera.doorbell": state("camera.doorbell", { friendly_name: "Doorbell" }),
  },
  entities: {
    "camera.doorbell": { entity_id: "camera.doorbell", device_id: "nest-1", platform: "nest" },
  },
  aliases: { "camera.porch_reolink": "camera.entrance" },
});

const ctx = (extra: Partial<EventReelMapContext> = {}): EventReelMapContext => ({
  cameras,
  nest: true,
  localize: getLocalize("en"),
  friendlyName: (id) => (id === "camera.garden" ? "Garden" : undefined),
  ...extra,
});

const doorbell: EventReelRecord = {
  id: "abc",
  start: "2026-10-08T13:44:55+02:00",
  end: null,
  camera: "camera.doorbell",
  title: "Child looks out of the door",
  description: "A child in a grey sweater opens the door.",
  category: "doorbell",
  labels: ["person", "chime"],
  key_frame: "media-source://media_source/local/event_reel/2026-10-08/abc.jpg",
  source: "nest",
  nest: { device_id: "nest-1", event_token: "TOKEN1" },
  analysis: "ok",
};

describe("eventReelToEvents", () => {
  it("maps a Nest doorbell event with its clip, thumbnail and key frame", () => {
    const [e] = eventReelToEvents([doorbell], ctx());
    expect(e).toMatchObject({
      id: "event_reel:abc",
      provider: "event_reel",
      sources: ["event_reel"],
      aliases: ["abc"],
      start: iso("2026-10-08T11:44:55Z"),
      end: undefined,
      title: "Child looks out of the door",
      description: "A child in a grey sweater opens the door.",
      category: "doorbell",
      camera: "camera.doorbell",
      clip: { kind: "mp4", path: "media-source://nest/nest-1/TOKEN1", resolve: true },
      labels: ["person", "chime"],
    });
    expect(e.thumbnail).toEqual([
      { kind: "image", path: "/api/nest/event_media/nest-1/TOKEN1/thumbnail" },
      {
        kind: "image",
        path: "media-source://media_source/local/event_reel/2026-10-08/abc.jpg",
        resolve: true,
      },
    ]);
  });

  it("leaves the Nest clip out when Nest is switched off", () => {
    const [e] = eventReelToEvents([doorbell], ctx({ nest: false }));
    expect(e.clip).toBeUndefined();
    expect(e.thumbnail).toHaveLength(1);
  });

  it("offers no clip for a Nest camera that only sends pictures", () => {
    const pictureOnly = {
      ...doorbell,
      nest: { device_id: "nest-1", event_token: "T", video: false },
    };
    const [e] = eventReelToEvents([pictureOnly], ctx());
    expect(e.clip).toBeUndefined();
    expect(e.thumbnail?.[0]).toEqual({
      kind: "image",
      path: "/api/nest/event_media/nest-1/T/thumbnail",
    });
  });

  it("resolves camera aliases and names unknown cameras", () => {
    const [aliased, unknown] = eventReelToEvents(
      [
        { id: "1", start: "2026-10-08T10:00:00Z", camera: "camera.porch_reolink", title: "A" },
        { id: "2", start: "2026-10-08T10:01:00Z", camera: "camera.garden", title: "B" },
      ],
      ctx(),
    );
    expect(aliased.camera).toBe("camera.entrance");
    expect(unknown.camera).toBeUndefined();
    expect(unknown.cameraLabel).toBe("Garden");
  });

  it("writes a title when the AI didn't answer", () => {
    const [ring, person] = eventReelToEvents(
      [
        { ...doorbell, id: "r", title: "", description: null, analysis: "failed" },
        {
          id: "p",
          start: "2026-10-08T10:00:00Z",
          camera: "camera.entrance",
          title: "",
          category: "person",
          labels: ["person"],
          analysis: "failed",
        },
      ],
      ctx(),
    );
    expect(ring.title).toBe("The doorbell rang at Doorbell");
    expect(ring.description).toBeUndefined();
    expect(person.title).toBe("Person at Entrance");
  });

  it("writes the fallback titles in Norwegian too", () => {
    const [ring] = eventReelToEvents(
      [{ ...doorbell, title: "" }],
      ctx({ localize: getLocalize("nb") }),
    );
    expect(ring.title).toBe("Det ringte på ved Doorbell");
  });

  it("names Event Reel's own labels and categories in Norwegian", () => {
    const [motion, vehicle] = eventReelToEvents(
      [
        { id: "m", start: "2026-10-08T10:00:00Z", camera: "camera.entrance", category: "motion" },
        {
          id: "v",
          start: "2026-10-08T09:00:00Z",
          camera: "camera.entrance",
          category: "vehicle",
          labels: ["sound", "vehicle"],
        },
      ],
      ctx({ localize: getLocalize("nb") }),
    );
    expect(motion.title).toBe("Bevegelse ved Entrance");
    expect(vehicle.title).toBe("Kjøretøy ved Entrance");
  });

  it("skips events without an id or a readable start, and maps unknown categories", () => {
    const events = eventReelToEvents(
      [
        { id: "", start: "2026-10-08T10:00:00Z", title: "No id" },
        { id: "x", start: "yesterday", title: "Bad time" },
        { id: "y", start: "2026-10-08T10:00:00Z", title: "Note", category: "something" },
      ],
      ctx(),
    );
    expect(events.map((e) => e.id)).toEqual(["event_reel:y"]);
    expect(events[0].category).toBe("custom");
  });
});

describe("Event Reel provider", () => {
  it("asks for the range as ISO times", async () => {
    const callWS = vi.fn().mockResolvedValue({ events: [doorbell] });
    const hass = { callWS, states: {} } as unknown as HomeAssistant;
    const provider = createEventReelProvider();
    const config = normalizeConfig({ type: "custom:event-reel-card", max_events: 50 });
    const events = await provider.fetch(
      { start: iso("2026-10-08T00:00:00Z"), end: iso("2026-10-08T23:59:59Z") },
      { hass, config, cameras, localize: getLocalize("en"), now: iso("2026-10-09T00:00:00Z") },
    );
    expect(callWS).toHaveBeenCalledWith({
      type: "event_reel/events/list",
      start_time: "2026-10-08T00:00:00.000Z",
      end_time: "2026-10-08T23:59:59.000Z",
      limit: 500,
    });
    expect(events.map((e) => e.id)).toEqual(["event_reel:abc"]);
  });

  it("keeps the limit inside what the integration accepts", async () => {
    const limits = [];
    for (const max_events of [6000, 400.3, 10]) {
      const callWS = vi.fn().mockResolvedValue({ events: [] });
      const hass = { callWS, states: {} } as unknown as HomeAssistant;
      const config = normalizeConfig({ type: "custom:event-reel-card", max_events });
      await createEventReelProvider().fetch(
        { start: iso("2026-10-08T00:00:00Z"), end: iso("2026-10-08T23:59:59Z") },
        { hass, config, cameras, localize: getLocalize("en"), now: iso("2026-10-09T00:00:00Z") },
      );
      limits.push(callWS.mock.calls[0][0].limit);
    }
    expect(limits).toEqual([5000, 800, 500]);
  });

  it("skips an integration that isn't loaded quietly, unless it was asked for", async () => {
    const notLoaded = { code: "not_loaded", message: "Event Reel is not loaded" };
    const hass = {
      callWS: vi.fn().mockRejectedValue(notLoaded),
      states: {},
    } as unknown as HomeAssistant;
    const range = { start: iso("2026-10-08T00:00:00Z"), end: iso("2026-10-08T23:59:59Z") };
    const run = (raw: Record<string, unknown>) =>
      createEventReelProvider().fetch(range, {
        hass,
        config: normalizeConfig({ type: "custom:event-reel-card", ...raw }),
        cameras,
        localize: getLocalize("en"),
        now: iso("2026-10-09T00:00:00Z"),
      });
    await expect(run({})).resolves.toEqual([]);
    await expect(run({ event_reel: true })).rejects.toBe(notLoaded);
  });

  it("finds the newest event before a time", async () => {
    const callWS = vi.fn().mockResolvedValue({ events: [doorbell] });
    const hass = { callWS } as unknown as HomeAssistant;
    const before = iso("2026-10-09T00:00:00Z");
    expect(await latestEventReelBefore(hass, before)).toBe(iso("2026-10-08T11:44:55Z"));
    expect(callWS).toHaveBeenCalledWith({
      type: "event_reel/events/list",
      end_time: "2026-10-09T00:00:00.000Z",
      limit: 1,
    });
  });
});

describe("merging Event Reel text", () => {
  const opts = {
    before: 15,
    after: 30,
    now: iso("2026-10-08T12:00:00Z"),
    showUnmatched: true,
    hideUnconfirmed: false,
  };

  it("joins Event Reel text to a Frigate review on the same camera", () => {
    const review = ev({
      id: "frigate:frigate:r1",
      provider: "frigate",
      camera: "camera.entrance",
      start: iso("2026-10-08T10:00:00Z"),
      end: iso("2026-10-08T10:00:40Z"),
      title: "Person at Entrance",
      category: "person",
    });
    const text = ev({
      id: "event_reel:t1",
      provider: "event_reel",
      camera: "camera.entrance",
      start: iso("2026-10-08T10:00:05Z"),
      title: "Courier leaves a parcel",
      category: "package",
    });
    const [merged] = mergeEvents([review, text], opts);
    expect(merged.id).toBe("frigate:frigate:r1");
    expect(merged.title).toBe("Courier leaves a parcel");
    expect(merged.category).toBe("package");
    expect(merged.sources).toEqual(["event_reel", "frigate"]);
  });

  it("makes one row of the same Nest event described by LLM Vision and Event Reel", () => {
    const clip = { kind: "mp4" as const, path: "media-source://nest/nest-1/TOKEN1", resolve: true };
    const llm = ev({
      id: "llmvision:u1",
      provider: "llmvision",
      camera: "camera.doorbell",
      start: iso("2026-10-08T11:44:56Z"),
      title: "Child looks out",
      category: "person",
      clip,
    });
    const reel = ev({
      id: "event_reel:abc",
      provider: "event_reel",
      camera: "camera.doorbell",
      start: iso("2026-10-08T11:44:55Z"),
      title: "Child opens the door",
      description: "A child in a grey sweater.",
      category: "doorbell",
      clip,
    });
    const other = ev({
      id: "event_reel:later",
      provider: "event_reel",
      camera: "camera.doorbell",
      start: iso("2026-10-08T11:50:00Z"),
      title: "Courier rings",
      clip: { ...clip, path: "media-source://nest/nest-1/TOKEN2" },
    });

    const rows = mergeEvents([llm, reel, other], opts);

    expect(rows.map((r) => r.id)).toEqual(["event_reel:abc", "event_reel:later"]);
    const [ring] = rows;
    expect(ring.title).toBe("Child opens the door");
    expect(ring.category).toBe("doorbell");
    expect(ring.sources).toEqual(["event_reel", "llmvision"]);
    expect(ring.aliases).toContain("llmvision:u1");
    expect(ring.extra).toEqual([
      { start: iso("2026-10-08T11:44:56Z"), title: "Child looks out", description: undefined },
    ]);
  });

  it("keeps both descriptions of a ring when the row also joins a Frigate review", () => {
    // A Nest doorbell whose stream Frigate records too: one camera, three sources.
    const clip = { kind: "mp4" as const, path: "media-source://nest/nest-1/TOKEN1", resolve: true };
    const review = ev({
      id: "frigate:frigate:r9",
      provider: "frigate",
      camera: "camera.entrance",
      start: iso("2026-10-08T11:44:50Z"),
      end: iso("2026-10-08T11:45:30Z"),
      title: "Person at Entrance",
      category: "person",
    });
    const llm = ev({
      id: "llmvision:u1",
      provider: "llmvision",
      camera: "camera.entrance",
      start: iso("2026-10-08T11:44:56Z"),
      title: "Child looks out",
      clip,
    });
    const reel = ev({
      id: "event_reel:abc",
      provider: "event_reel",
      camera: "camera.entrance",
      start: iso("2026-10-08T11:44:55Z"),
      title: "Child opens the door",
      category: "doorbell",
      clip,
    });

    const [row, ...others] = mergeEvents([review, llm, reel], opts);

    expect(others).toEqual([]);
    expect(row.id).toBe("frigate:frigate:r9");
    expect(row.title).toBe("Child opens the door");
    expect(row.extra?.map((x) => x.title)).toEqual(["Child looks out"]);
    expect(row.sources).toEqual(["event_reel", "llmvision", "frigate"]);
  });
});

describe("AI text that says nothing", () => {
  const opts = {
    before: 15,
    after: 30,
    now: iso("2026-10-08T12:00:00Z"),
    showUnmatched: true,
    hideUnconfirmed: false,
  };
  const review = (metadata: FrigateReviewMetadata | null = null) =>
    reviewToEvent(
      {
        id: "r1",
        camera: "entrance",
        start_time: iso("2026-10-08T10:00:00Z"),
        end_time: iso("2026-10-08T10:00:50Z"),
        severity: "alert",
        data: { objects: ["person"], metadata },
      },
      "frigate",
      { cameras, localize: getLocalize("en") },
    );
  /** What the integration stores when the AI didn't answer: no title and no description. */
  const failed: EventReelRecord = {
    id: "failed",
    start: "2026-10-08T10:00:02Z",
    camera: "camera.entrance",
    title: "",
    description: null,
    category: "person",
    labels: ["person"],
    source: "trigger",
    analysis: "failed",
  };
  const described: EventReelRecord = {
    ...failed,
    id: "described",
    start: "2026-10-08T10:00:20Z",
    title: "Courier leaves a parcel",
    description: "A courier puts a box by the door.",
    category: "package",
    analysis: "ok",
  };
  const merge = (records: EventReelRecord[], ...others: ReelEvent[]) =>
    mergeEvents([...others, ...eventReelToEvents(records, ctx())], opts);

  it("names the row by the first text with content, not by an earlier failed one", () => {
    const rows = merge([failed, described], review());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "frigate:frigate:r1",
      title: "Courier leaves a parcel",
      description: "A courier puts a box by the door.",
      category: "package",
      analysis: "ok",
      start: iso("2026-10-08T10:00:00Z"),
    });
    // The failed attempt stays in the detail, with its own outcome.
    expect(rows[0].extra).toMatchObject([{ title: "Person at Entrance", analysis: "failed" }]);
    expect(rows[0].aliases).toEqual(
      expect.arrayContaining(["event_reel:failed", "event_reel:described"]),
    );
  });

  it("starts the row at the earliest text even when a later one names it", () => {
    const early = { ...failed, start: "2026-10-08T09:59:50Z" };
    expect(merge([early, described], review())[0].start).toBe(iso("2026-10-08T09:59:50Z"));
  });

  it("keeps Frigate's own title and summary together when the AI text failed", () => {
    const summary = { title: "Courier delivers a parcel", shortSummary: "A courier leaves a box." };
    const [row] = merge([failed], review(summary));
    expect(row.title).toBe("Courier delivers a parcel");
    expect(row.description).toBe("A courier leaves a box.");
    // The text shown is Frigate's, so the failure belongs to the failed text alone.
    expect(row.analysis).toBeUndefined();
    expect(row.extra).toMatchObject([{ title: "Person at Entrance", analysis: "failed" }]);
    expect(row.sources).toEqual(["event_reel", "frigate"]);
  });

  it("still says the doorbell rang when nobody described the moment", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"] };
    const [row] = merge([ring], review());
    expect(row).toMatchObject({
      title: "The doorbell rang at Entrance",
      category: "doorbell",
      analysis: "failed",
    });
    expect(row.extra).toBeUndefined();
  });

  it("stays a doorbell moment when the ring's own analysis failed and a later text names it", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"] };
    const [row] = merge([ring, described], review());
    expect(row).toMatchObject({ title: "Courier leaves a parcel", category: "doorbell" });
    expect(row.extra).toMatchObject([{ title: "The doorbell rang at Entrance" }]);
  });

  it("names a shared Nest clip by the text with content, and keeps the row's id and time", () => {
    const nest = { device_id: "nest-1", event_token: "TOKEN1" };
    const camera = "camera.doorbell";
    const rows = merge([
      { ...failed, nest, camera },
      { ...described, nest, camera },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "event_reel:failed",
      start: iso("2026-10-08T10:00:02Z"),
      title: "Courier leaves a parcel",
      description: "A courier puts a box by the door.",
      category: "package",
      analysis: "ok",
    });
    expect(rows[0].extra).toMatchObject([{ title: "Person at Doorbell", analysis: "failed" }]);
  });

  it("keeps Nest's ring title when the text about it failed", () => {
    const row = ev({
      id: "nest:nest-1:1",
      provider: "nest",
      camera: "camera.doorbell",
      start: iso("2026-10-08T10:00:00Z"),
      title: "The doorbell rang at Doorbell",
      category: "doorbell",
      aliases: ["TOKEN1"],
    });
    const nest = { device_id: "nest-1", event_token: "TOKEN1" };
    const [merged] = merge([{ ...failed, nest, camera: "camera.doorbell" }], row);
    expect(merged.title).toBe("The doorbell rang at Doorbell");
    expect(merged.category).toBe("doorbell");
  });

  describe("on a Nest row with the same title", () => {
    const nest = { device_id: "nest-1", event_token: "TOKEN1" };
    const nestRing = ev({
      id: "nest:nest-1:1",
      provider: "nest",
      camera: "camera.doorbell",
      start: iso("2026-10-08T10:00:00Z"),
      title: "The doorbell rang at Doorbell",
      category: "doorbell",
      aliases: ["TOKEN1"],
    });
    const ring: EventReelRecord = {
      ...failed,
      nest,
      camera: "camera.doorbell",
      category: "doorbell",
      labels: ["chime"],
    };

    it("shows a failed analysis on the row instead of repeating its title", () => {
      const [row] = merge([ring], nestRing);
      expect(row).toMatchObject({ title: "The doorbell rang at Doorbell", analysis: "failed" });
      expect(row.extra).toBeUndefined();
      expect(row.aliases).toContain("event_reel:failed");
    });

    it("says it once when a second attempt failed too", () => {
      const [row] = merge(
        [ring, { ...ring, id: "again", start: "2026-10-08T10:00:09Z" }],
        nestRing,
      );
      expect(row.analysis).toBe("failed");
      expect(row.extra).toBeUndefined();
      expect(row.aliases).toContain("event_reel:again");
    });

    it("still lists a failed text that says something else", () => {
      const person = { ...ring, id: "person", category: "person", labels: ["person"] };
      const [row] = merge([person], nestRing);
      expect(row.analysis).toBeUndefined();
      expect(row.extra).toMatchObject([{ title: "Person at Doorbell", analysis: "failed" }]);
    });

    it("still lists the failed attempt when another text describes the ring", () => {
      const [row] = merge(
        [ring, { ...ring, id: "ok", description: "A child waits.", analysis: "ok" }],
        nestRing,
      );
      expect(row).toMatchObject({ description: "A child waits.", analysis: "ok" });
      expect(row.extra).toMatchObject([
        { title: "The doorbell rang at Doorbell", analysis: "failed" },
      ]);
    });
  });

  it("says a failure once when two failed texts share a clip or a review", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"] };
    const again = { ...ring, id: "again", start: "2026-10-08T10:00:09Z" };
    const [onReview] = merge([ring, again], review());
    const [shared] = merge([
      { ...ring, nest: nestRef },
      { ...again, nest: nestRef },
    ]);
    for (const row of [onReview, shared]) {
      expect(row).toMatchObject({ title: "The doorbell rang at Entrance", analysis: "failed" });
      expect(row.extra).toBeUndefined();
    }
  });

  it("still lists a second failed attempt that came from somewhere else", () => {
    const manual = {
      ...failed,
      id: "manual",
      start: "2026-10-08T10:00:09Z",
      source: "service",
      nest: nestRef,
    };
    const both = [{ ...failed, nest: nestRef }, manual];
    for (const [row] of [merge(both), merge(both, review())]) {
      expect(row).toMatchObject({ title: "Person at Entrance", origin: "trigger" });
      expect(row.extra).toMatchObject([
        { start: iso("2026-10-08T10:00:09Z"), analysis: "failed", origin: "service" },
      ]);
    }
  });

  it("still lists a second text under the row's title that has a description or a frame", () => {
    const second = { ...failed, id: "second", start: "2026-10-08T10:00:09Z" };
    const [framed] = merge(
      [failed, { ...second, key_frame: "/second.jpg", key_frame_number: 2, frame_count: 3 }],
      review(),
    );
    expect(framed.extra).toMatchObject([{ selectedFrame: { number: 2, total: 3 } }]);
    const [worded] = merge(
      [
        { ...failed, analysis: "ok", description: "A courier waits." },
        { ...second, analysis: "ok", description: "The courier leaves." },
      ],
      review(),
    );
    expect(worded.description).toBe("A courier waits.");
    expect(worded.extra).toMatchObject([{ description: "The courier leaves." }]);
  });

  it("never marks Frigate's own summary as a failed analysis, even under the same title", () => {
    const [row] = merge([failed], review({ shortSummary: "A courier leaves a box." }));
    expect(row).toMatchObject({
      title: "Person at Entrance",
      description: "A courier leaves a box.",
    });
    expect(row.analysis).toBeUndefined();
    expect(row.extra).toMatchObject([{ title: "Person at Entrance", analysis: "failed" }]);
  });

  /** An LLM Vision text about the doorbell's Nest event TOKEN1. */
  const llmText = (start: string, title: string, description: string) =>
    ev({
      id: "llmvision:u1",
      provider: "llmvision",
      camera: "camera.entrance",
      start: iso(start),
      title,
      description,
      category: "person",
      nestToken: "TOKEN1",
    });
  const nestRef = { device_id: "nest-1", event_token: "TOKEN1" };

  it("keeps the media's category with its title when the AI text failed", () => {
    const summary = { title: "Courier delivers a parcel", shortSummary: "A courier leaves a box." };
    const wrong = { ...failed, category: "animal", labels: ["dog"] };
    expect(merge([wrong], review(summary))[0].category).toBe("person");
    const ring = { ...failed, category: "doorbell", labels: ["chime"] };
    expect(merge([ring], review(summary))[0]).toMatchObject({
      title: "Courier delivers a parcel",
      category: "doorbell",
    });
    const nestPerson = ev({
      id: "nest:nest-1:1",
      provider: "nest",
      camera: "camera.doorbell",
      start: iso("2026-10-08T10:00:00Z"),
      title: "Person at Doorbell",
      category: "person",
      aliases: ["TOKEN1"],
    });
    expect(merge([{ ...wrong, nest: nestRef }], nestPerson)[0].category).toBe("person");
  });

  it("prefers a ring when every text about the moment failed", () => {
    const ring = {
      ...failed,
      id: "ring",
      start: "2026-10-08T10:00:10Z",
      category: "doorbell",
      labels: ["chime"],
    };
    expect(merge([failed, ring], review())[0]).toMatchObject({
      title: "The doorbell rang at Entrance",
      category: "doorbell",
      extra: [{ title: "Person at Entrance", analysis: "failed" }],
    });
  });

  it("takes the frame choice from the text that names the row", () => {
    const chosen = { ...described, key_frame: "/chosen.jpg", key_frame_number: 2, frame_count: 3 };
    const [row] = merge([{ ...failed, key_frame: "/failed.jpg" }, chosen], review());
    expect(row.selectedFrame).toMatchObject({ number: 2, total: 3 });
    expect(row.thumbnail?.[0].path).toBe("/chosen.jpg");
  });

  it("keeps a generated title when the described text about a shared clip has none", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"], nest: nestRef };
    const llm = llmText("2026-10-08T10:00:05Z", "", "A child waits on the step.");
    expect(merge([ring], llm)[0]).toMatchObject({
      title: "The doorbell rang at Entrance",
      genericTitle: true,
      description: "A child waits on the step.",
      category: "doorbell",
    });
  });

  it("orders texts by their own times when two of them share a clip", () => {
    // The clip's first text failed before the independent one; its good text came after it.
    const early = { ...failed, nest: nestRef };
    const own = { ...described, start: "2026-10-08T10:00:10Z" };
    const late = llmText("2026-10-08T10:00:20Z", "Courier walks away", "The courier leaves.");
    const [row, ...others] = merge([early, own], late, review());
    expect(others).toEqual([]);
    expect(row.title).toBe("Courier leaves a parcel");
    expect(row.extra?.map((x) => [x.start, x.title])).toEqual([
      [iso("2026-10-08T10:00:02Z"), "Person at Entrance"],
      [iso("2026-10-08T10:00:20Z"), "Courier walks away"],
    ]);
  });

  it("doesn't stretch the clip to a late text that shares an earlier one's Nest event", () => {
    const early = { ...described, start: "2026-10-08T10:00:05Z", nest: nestRef };
    const late = llmText("2026-10-08T10:30:00Z", "Courier at the door", "Described much later.");
    const [row, ...others] = merge([early], late, review());
    expect(others).toEqual([]);
    expect(row.end).toBe(iso("2026-10-08T10:00:50Z"));
  });

  it("keeps the ring's title on a review when the described text has none", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"], nest: nestRef };
    const llm = llmText("2026-10-08T10:00:05Z", "", "A child waits on the step.");
    expect(merge([ring], llm, review())[0]).toMatchObject({
      title: "The doorbell rang at Entrance",
      description: "A child waits on the step.",
      category: "doorbell",
    });
  });

  it("names a shared clip by its ring when both analyses failed", () => {
    const person = { ...failed, nest: nestRef };
    const ring = {
      ...person,
      id: "ring",
      start: "2026-10-08T10:00:10Z",
      category: "doorbell",
      labels: ["chime"],
    };
    const named = { title: "The doorbell rang at Entrance", category: "doorbell" };
    expect(merge([person, ring])[0]).toMatchObject(named);
    expect(merge([person, ring], review())[0]).toMatchObject(named);
  });

  it("keeps the category of a described text over a doorbell text after it", () => {
    const early = { ...failed, nest: nestRef };
    const parcel = { ...described, start: "2026-10-08T10:00:05Z" };
    const guess = {
      ...llmText("2026-10-08T10:00:20Z", "Someone at the door", "A person waits."),
      category: "doorbell" as const,
    };
    expect(merge([early, parcel], guess, review())[0]).toMatchObject({
      title: "Courier leaves a parcel",
      category: "package",
    });
  });

  it("lists a flagged review's summary among the other texts by time", () => {
    const flagged = review({
      title: "Person tries the door",
      shortSummary: "A person pulls the handle.",
      potential_threat_level: 1,
    });
    const early = { ...failed, start: "2026-10-08T09:59:50Z" };
    expect(merge([early, described], flagged)[0].extra?.map((x) => x.title)).toEqual([
      "Person at Entrance",
      "Person tries the door",
    ]);
  });

  it("says the doorbell rang when the text that describes the moment has no title of its own", () => {
    const ring = { ...failed, category: "doorbell", labels: ["chime"] };
    const untitled = { ...described, title: "", category: "person" };
    const expected = {
      title: "The doorbell rang at Entrance",
      description: "A courier puts a box by the door.",
      category: "doorbell",
    };
    expect(merge([ring, untitled], review())[0]).toMatchObject(expected);
    const shared = merge([
      { ...ring, nest: nestRef },
      { ...untitled, nest: nestRef },
    ]);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject(expected);
    // Frigate wrote a summary but no title.
    expect(merge([ring], review({ shortSummary: "A person waits." }))[0]).toMatchObject({
      title: "The doorbell rang at Entrance",
      description: "A person waits.",
      category: "doorbell",
    });
  });

  it("never puts one text's own title above another text's description", () => {
    const untitled = llmText("2026-10-08T10:00:05Z", "", "A courier leaves a parcel.");
    const dog = {
      ...described,
      start: "2026-10-08T10:00:10Z",
      title: "A dog runs past",
      description: "A brown dog runs by.",
      category: "animal",
    };
    const [row] = merge([dog], untitled, review());
    expect(row).toMatchObject({
      title: "Person at Entrance",
      description: "A courier leaves a parcel.",
    });
    expect(row.extra?.map((x) => x.title)).toEqual(["A dog runs past"]);
    const [shared] = merge([{ ...dog, nest: nestRef }], untitled);
    expect(shared.description).toBe("A courier leaves a parcel.");
    expect(shared.title).not.toBe("A dog runs past");
  });

  it("lists no extra text for an event without any words", () => {
    const blank = { ...llmText("2026-10-08T10:00:30Z", "", ""), description: undefined };
    const [row] = merge([described], blank, review());
    expect(row.title).toBe("Courier leaves a parcel");
    expect(row.extra).toBeUndefined();
  });

  it("never blanks a title with an LLM Vision event that has none", () => {
    const blank = ev({
      id: "llmvision:u1",
      provider: "llmvision",
      camera: "camera.entrance",
      start: iso("2026-10-08T10:00:05Z"),
      title: "",
    });
    expect(merge([], review(), blank)[0].title).toBe("Person at Entrance");
  });
});

describe("event_reel config", () => {
  it("is on by default and can be switched off", () => {
    expect(normalizeConfig({ type: "x" }).event_reel).toEqual({ enabled: true, explicit: false });
    expect(normalizeConfig({ type: "x", event_reel: false }).event_reel).toEqual({
      enabled: false,
      explicit: true,
    });
  });

  it("round-trips through the editor toggle", () => {
    const base = { type: "custom:event-reel-card" };
    const off = formToConfig({ ...configToForm(base), event_reel_enabled: false }, base);
    expect(off.event_reel).toBe(false);
    const on = formToConfig({ ...configToForm(off), event_reel_enabled: true }, off, base);
    expect("event_reel" in on).toBe(false);
  });
});

describe("archive and key frames", () => {
  it("keeps an AI choice ahead of both Nest and Frigate stills after merging", () => {
    const [text] = eventReelToEvents([{ ...doorbell, key_frame_number: 3, frame_count: 4 }], ctx());
    const review = ev({
      id: "frigate:r",
      provider: "frigate",
      camera: "camera.doorbell",
      start: iso("2026-10-08T11:44:50Z"),
      end: iso("2026-10-08T11:45:30Z"),
      thumbnail: [{ kind: "image", path: "/review.jpg" }],
    });
    const [row] = mergeEvents([review, text], {
      before: 15,
      after: 30,
      now: iso("2026-10-08T12:00:00Z"),
      showUnmatched: true,
      hideUnconfirmed: false,
    });
    expect(row.id).toBe("frigate:r");
    expect(row.thumbnail?.map((m) => m.path)).toEqual([
      "media-source://media_source/local/event_reel/2026-10-08/abc.jpg",
      "/review.jpg",
      expect.stringContaining("TOKEN1"),
    ]);
    expect(row.selectedFrame).toMatchObject({ number: 3, total: 4 });
    expect(row.analysis).toBe("ok");
    expect(row.origin).toBe("nest");
  });
  it("ignores an out-of-range choice and unknown outcome", () => {
    const [text] = eventReelToEvents(
      [{ ...doorbell, key_frame_number: 7, frame_count: 3, analysis: "unknown" }],
      ctx(),
    );
    expect(text.selectedFrame).toBeUndefined();
    expect(text.thumbnail?.[0].path).toContain("TOKEN1");
    expect(text.analysis).toBeUndefined();
  });
  it("combines text across visible fields with camera, outcome, origin and category", () => {
    const rows = archiveRows(
      eventReelToEvents(
        [
          doorbell,
          { ...doorbell, id: "b", analysis: "failed" },
          { ...doorbell, id: "c", source: "service" },
          { ...doorbell, id: "d", category: "motion" },
          { ...doorbell, id: "e", camera: "camera.entrance" },
        ],
        ctx(),
      ),
      () => "Porch",
      getLocalize("nb"),
    );
    expect(
      searchArchive(rows, {
        query: "PORCH sweater ringeklokke",
        camera: "camera.doorbell",
        analysis: "ok",
        origin: "nest",
        category: "doorbell",
      }).map((r) => r.event.id),
    ).toEqual(["event_reel:abc"]);
    expect(searchArchive(rows, { ...emptyArchiveFilter(), query: "TOKEN1" })).toEqual([]);
  });
  it("keeps history requests opt-in across editor changes", () => {
    const base = { type: "custom:event-reel-card" };
    expect(normalizeConfig(base).search).toBe(false);
    expect(formToConfig({ ...configToForm(base), search: true }, base)).toEqual({
      ...base,
      search: true,
    });
  });
});
