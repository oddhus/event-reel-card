import { describe, expect, it } from "vitest";
import { countsAsStall, missingStatus, offersDownload, stallVerdict } from "../src/core/playback";

// readyState values from the HTML spec.
const HAVE_NOTHING = 0;
const HAVE_METADATA = 1;
const HAVE_CURRENT_DATA = 2;
const HAVE_FUTURE_DATA = 3;
const HAVE_ENOUGH_DATA = 4;

const base = { native: true, bufferedAhead: 0, stalledBefore: false };

describe("stallVerdict", () => {
  it("keeps waiting while data arrives and the start limit hasn't passed", () => {
    expect(stallVerdict({ ...base, idle: 5, elapsed: 30, readyState: HAVE_METADATA })).toBe("wait");
    expect(
      stallVerdict({ ...base, native: false, idle: 20, elapsed: 40, readyState: HAVE_NOTHING }),
    ).toBe("wait");
  });

  it("treats a first native stall as the network, not the codec", () => {
    // Nothing loaded at all.
    expect(stallVerdict({ ...base, idle: 13, elapsed: 13, readyState: HAVE_NOTHING })).toBe(
      "unavailable",
    );
    // The manifest and init segment arrived, then the first segment stalled.
    expect(stallVerdict({ ...base, idle: 13, elapsed: 20, readyState: HAVE_METADATA })).toBe(
      "unavailable",
    );
    // A progressive MP4 that stalled right after its first frame.
    expect(stallVerdict({ ...base, idle: 13, elapsed: 20, readyState: HAVE_CURRENT_DATA })).toBe(
      "unavailable",
    );
  });

  it("blames the decoder when a native player buffered ahead and still won't play", () => {
    expect(stallVerdict({ ...base, idle: 13, elapsed: 20, readyState: HAVE_FUTURE_DATA })).toBe(
      "codec",
    );
    expect(stallVerdict({ ...base, idle: 1, elapsed: 46, readyState: HAVE_ENOUGH_DATA })).toBe(
      "codec",
    );
  });

  it("blames the decoder when the same camera stalls again after its metadata loaded", () => {
    const again = { ...base, stalledBefore: true, idle: 13, elapsed: 20 };
    expect(stallVerdict({ ...again, readyState: HAVE_METADATA })).toBe("codec");
    // Without metadata it's still the network, however often it happens.
    expect(stallVerdict({ ...again, readyState: HAVE_NOTHING })).toBe("unavailable");
  });

  it("blames the decoder when seconds of media are buffered and still don't play", () => {
    // Safari can stay at HAVE_METADATA when it can't decode the frames it downloaded.
    const stuck = { ...base, idle: 13, elapsed: 20, readyState: HAVE_METADATA };
    expect(stallVerdict({ ...stuck, bufferedAhead: 8 })).toBe("codec");
    expect(stallVerdict({ ...stuck, bufferedAhead: 1 })).toBe("unavailable");
  });

  it("never blames the decoder for hls.js, which reports decode errors itself", () => {
    const hls = { ...base, native: false, stalledBefore: true, readyState: HAVE_ENOUGH_DATA };
    expect(stallVerdict({ ...hls, idle: 26, elapsed: 30 })).toBe("unavailable");
    expect(stallVerdict({ ...hls, idle: 1, elapsed: 46 })).toBe("unavailable");
  });

  it("gives hls.js longer than a native player before calling it a stall", () => {
    const at20 = { idle: 20, elapsed: 20, readyState: HAVE_NOTHING };
    expect(stallVerdict({ ...base, ...at20, native: false })).toBe("wait");
    expect(stallVerdict({ ...base, ...at20 })).toBe("unavailable");
  });
});

describe("countsAsStall", () => {
  it("counts native stalls that got as far as the metadata", () => {
    expect(countsAsStall(true, HAVE_METADATA)).toBe(true);
    expect(countsAsStall(true, HAVE_NOTHING)).toBe(false);
    expect(countsAsStall(false, HAVE_ENOUGH_DATA)).toBe(false);
  });
});

describe("offersDownload", () => {
  it("hides Download once the recording is known to be deleted", () => {
    expect(offersDownload("deleted")).toBe(false);
    // A moment Frigate never recorded has no file either.
    expect(offersDownload("no_recording")).toBe(false);
  });

  it("keeps it while the clip loads or plays, and when it stalled or can't be decoded", () => {
    // The file may exist: a stall is the network, a codec failure is this browser.
    for (const status of ["loading", "playing", "unavailable", "codec"] as const) {
      expect(offersDownload(status)).toBe(true);
    }
  });
});

describe("missingStatus (a VOD that answers 404)", () => {
  const now = 1_800_000_000;

  it("is a deleted recording for a review, however recent", () => {
    expect(missingStatus(true, now - 5, now)).toBe("deleted");
    expect(missingStatus(true, now - 86400, now)).toBe("deleted");
  });

  it("is no recording for a moment without a review that ended two minutes ago or more", () => {
    expect(missingStatus(false, now - 120, now)).toBe("no_recording");
    expect(missingStatus(false, now - 86400, now)).toBe("no_recording");
  });

  it("is unavailable (Try again) for a moment that ended under two minutes ago", () => {
    // Frigate may still hold its segments in the cache; they can turn up a minute later.
    expect(missingStatus(false, now - 119, now)).toBe("unavailable");
    expect(missingStatus(false, now + 15, now)).toBe("unavailable");
  });
});
