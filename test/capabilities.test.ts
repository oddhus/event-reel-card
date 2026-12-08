import { describe, expect, it } from "vitest";
import { hasSource, providerStatus, supportsRangePreview } from "../src/core/capabilities";
import { normalizeConfig } from "../src/config";

const none = { llmvision: false, event_reel: false, frigate: false, nest: false };
const card = (extra: Record<string, unknown> = {}) =>
  normalizeConfig({ type: "custom:event-reel-card", ...extra });

describe("hasSource", () => {
  it("is false for a bare card on Home Assistant core", () => {
    expect(hasSource(card(), none)).toBe(false);
    // Nest alone only adds doorbell clips to AI events; it brings no events of its own.
    expect(hasSource(card(), { ...none, nest: true })).toBe(false);
  });

  it("is true once entities are listed", () => {
    expect(hasSource(card({ entities: ["lock.front_door"] }), none)).toBe(true);
  });

  it("is true when an optional integration is installed and not switched off", () => {
    expect(hasSource(card(), { ...none, frigate: true })).toBe(true);
    expect(hasSource(card(), { ...none, event_reel: true })).toBe(true);
    expect(hasSource(card(), { ...none, llmvision: true })).toBe(true);
  });

  it("is false when the only installed integration is switched off", () => {
    expect(hasSource(card({ frigate: false }), { ...none, frigate: true })).toBe(false);
    // The editor switches a provider off this way and keeps its options.
    expect(hasSource(card({ frigate: { enabled: false } }), { ...none, frigate: true })).toBe(
      false,
    );
  });

  it("is false when a configured integration isn't installed", () => {
    expect(hasSource(card({ llmvision: true }), none)).toBe(false);
  });
});

describe("Nest events as a source", () => {
  it("count only when switched on and Nest is installed", () => {
    const on = card({ nest: { events: true } });
    expect(hasSource(on, { ...none, nest: true })).toBe(true);
    expect(hasSource(on, none)).toBe(false);
    expect(providerStatus("nest", on, none)).toBe("missing");
    expect(providerStatus("nest", card({ nest: true }), { ...none, nest: true })).toBe("off");
    expect(
      providerStatus("nest", card({ nest: { enabled: false, events: true } }), {
        ...none,
        nest: true,
      }),
    ).toBe("off");
  });
});

describe("supportsRangePreview", () => {
  it("is true from integration 5.16.0 on", () => {
    for (const v of ["5.16.0", "v5.16.0", "5.16.1", "5.17.0-beta.2", "6.0.0", " 5.16.0 "]) {
      expect(supportsRangePreview(v), v).toBe(true);
    }
  });

  it("counts a prerelease of 5.16.0 as older, as semver orders it", () => {
    expect(supportsRangePreview("5.16.0-beta.1")).toBe(false);
    expect(supportsRangePreview("v5.16.0-rc.2")).toBe(false);
  });

  it("is false before it, and for anything it can't read", () => {
    for (const v of [
      "5.15.7",
      "5.15.6",
      "4.99.99",
      "5.16",
      "5.16.0.1",
      "",
      "dev",
      undefined,
      null,
      5.16,
    ]) {
      expect(supportsRangePreview(v), String(v)).toBe(false);
    }
  });
});
