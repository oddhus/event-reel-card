import { describe, expect, it } from "vitest";
import type { HomeAssistant } from "../src/ha-types";
import { probeRangePreview } from "../src/providers/frigate";

const hassAnswering = (answer: (msg: Record<string, unknown>) => unknown) =>
  ({
    callWS: (msg: Record<string, unknown>) => Promise.resolve().then(() => answer(msg)),
  }) as unknown as HomeAssistant;

describe("probeRangePreview", () => {
  it("asks HA for the Frigate integration's manifest", async () => {
    const asked: Record<string, unknown>[] = [];
    await probeRangePreview(
      hassAnswering((msg) => {
        asked.push(msg);
        return { domain: "frigate", version: "5.16.0" };
      }),
    );
    expect(asked).toEqual([{ type: "manifest/get", integration: "frigate" }]);
  });

  it("says yes for a release with the preview route and no for one without", async () => {
    expect(await probeRangePreview(hassAnswering(() => ({ version: "5.16.0" })))).toBe(true);
    expect(await probeRangePreview(hassAnswering(() => ({ version: "5.15.7" })))).toBe(false);
  });

  it("says no when the manifest has no usable version", async () => {
    expect(await probeRangePreview(hassAnswering(() => ({ domain: "frigate" })))).toBe(false);
    expect(await probeRangePreview(hassAnswering(() => null))).toBe(false);
  });

  it("has no answer when HA refuses, so it can be asked again", async () => {
    const refusing = hassAnswering(() => {
      throw new Error("Connection lost");
    });
    expect(await probeRangePreview(refusing)).toBeUndefined();
  });
});
