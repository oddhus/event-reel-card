// What is installed, so optional providers can be skipped quietly (PLAN.md §3.8).

import type { NormalizedConfig } from "../config";
import type { HomeAssistant } from "../ha-types";
import type { CameraRegistry } from "./cameras";

export type Capabilities = {
  llmvision: boolean;
  event_reel: boolean;
  frigate: boolean;
  nest: boolean;
};

export function detectCapabilities(hass: HomeAssistant, cameras: CameraRegistry): Capabilities {
  const components = hass.config?.components ?? [];
  return {
    llmvision: !!hass.services?.llmvision?.get_events,
    event_reel: !!hass.services?.event_reel?.get_events,
    frigate: cameras.frigateInstances().length > 0,
    nest: components.includes("nest"),
  };
}

export type ProviderStatus = "active" | "off" | "missing";

/** "missing" is shown as a warning only for providers the user configured explicitly. */
export function providerStatus(
  type: "entity" | "llmvision" | "event_reel" | "frigate" | "nest",
  config: NormalizedConfig,
  caps: Capabilities,
): ProviderStatus {
  if (type === "entity") return config.entities.length ? "active" : "off";
  // Nest always supplies clips for AI events; as a source of rows it is opt-in.
  if (type === "nest" && !config.nest.events) return "off";
  const toggle = config[type];
  if (!toggle.enabled) return "off";
  return caps[type] ? "active" : "missing";
}

/** Whether any provider can bring events; with none, the card shows how to set it up. */
export function hasSource(config: NormalizedConfig, caps: Capabilities): boolean {
  return (["entity", "llmvision", "event_reel", "frigate", "nest"] as const).some(
    (type) => providerStatus(type, config, caps) === "active",
  );
}

/** The first Frigate integration release with the time-range preview route (§2.2). */
const RANGE_PREVIEW_SINCE = [5, 16, 0];

/**
 * Whether a Frigate integration version (its manifest's `version`, such as "5.16.0") has
 * the time-range preview route. A prerelease of 5.16.0 itself counts as older, as semver
 * orders it: which betas had the route isn't known. Anything unreadable counts as no.
 */
export function supportsRangePreview(version: unknown): boolean {
  if (typeof version !== "string") return false;
  const match = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) return false;
  const parts = match.slice(1, 4).map(Number);
  for (let i = 0; i < RANGE_PREVIEW_SINCE.length; i++) {
    if (parts[i] !== RANGE_PREVIEW_SINCE[i]) return parts[i] > RANGE_PREVIEW_SINCE[i];
  }
  return !match[4];
}
