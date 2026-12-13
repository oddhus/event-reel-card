// Links AI text events (LLM Vision, Event Reel) to media events (Frigate reviews) on the same
// camera, so one real-world moment becomes one row. Pure; see PLAN.md §3.5.

import type { Category, ReelEvent } from "../types";

export type MergeOptions = {
  /** Seconds a text event may precede the media start. */
  before: number;
  /** Seconds a text event may follow the media end. */
  after: number;
  now: number;
  showUnmatched: boolean;
  /** Hide unmatched media on cameras that have an AI producer, after `graceSeconds`. */
  hideUnconfirmed: boolean;
  graceSeconds?: number;
};

/** Providers whose events are AI text about a camera moment. */
export const AI_PROVIDERS = ["llmvision", "event_reel"];

const isText = (e: ReelEvent) => AI_PROVIDERS.includes(e.provider) && !!e.camera;
const isMedia = (e: ReelEvent) => e.provider === "frigate";

const VAGUE: Category[] = ["motion", "custom"];

/** An explicitly chosen frame leads the still chain. Keep all existing media fallbacks. */
function descriptionMedia(texts: ReelEvent[], media?: ReelEvent) {
  const info = texts.find((e) => e.selectedFrame) ?? texts.find((e) => e.analysis ?? e.origin);
  const selected = info?.selectedFrame;
  const stills = [...(media?.thumbnail ?? []), ...texts.flatMap((t) => t.thumbnail ?? [])];
  return {
    analysis: info?.analysis,
    origin: info?.origin,
    selectedFrame: selected,
    thumbnail: selected
      ? [selected.image, ...stills.filter((m) => m.path !== selected.image.path)]
      : stills,
  };
}

function mergeGroup(media: ReelEvent, texts: ReelEvent[]): ReelEvent {
  const [first, ...rest] = texts;
  // A text may already carry extra descriptions (the same clip described twice).
  const extra = [
    // A threat level comes with Frigate's own summary, which explains it: keep that text
    // when the AI text replaces it (without a description, the row falls back to it).
    ...(media.threat && media.description && first.description
      ? [{ start: media.start, title: media.title, description: media.description }]
      : []),
    ...(first.extra ?? []),
    ...rest.flatMap((t) => [
      { start: t.start, title: t.title, description: t.description },
      ...(t.extra ?? []),
    ]),
  ];
  return {
    ...media,
    sources: [...new Set([...texts.flatMap((t) => t.sources), ...media.sources])],
    aliases: [...(media.aliases ?? []), ...texts.flatMap((t) => [t.id, ...(t.aliases ?? [])])],
    start: Math.min(media.start, first.start),
    // An AI moment just after the review ended must still be inside the clip.
    end: media.end === undefined ? undefined : Math.max(media.end, ...texts.map((t) => t.start)),
    title: first.title,
    description: first.description ?? media.description,
    extra: extra.length ? extra : undefined,
    category: VAGUE.includes(first.category) ? media.category : first.category,
    ...descriptionMedia(texts, media),
    raw: { media: media.raw, texts: texts.map((t) => t.raw) },
  };
}

/**
 * Two AI producers describing the same Nest event share its clip: keep the earliest text as
 * the row and the others as extra text, so a ring described twice is still one row.
 */
function collapseSameClip(texts: ReelEvent[]): ReelEvent[] {
  // The Nest event, so a text whose clip wasn't found still meets its twin; else the clip.
  const keyOf = (t: ReelEvent) => {
    const token = nestToken(t);
    return token ? `nest:${token}` : t.clip?.path;
  };
  const byClip = new Map<string, ReelEvent[]>();
  const out: ReelEvent[] = [];
  for (const t of texts) {
    const key = keyOf(t);
    if (!key) {
      out.push(t);
      continue;
    }
    const list = byClip.get(key);
    if (list) list.push(t);
    else {
      byClip.set(key, [t]);
      out.push(t);
    }
  }
  return out.map((t) => {
    const key = keyOf(t);
    const same = key ? (byClip.get(key) ?? []) : [];
    if (same.length < 2) return t;
    const [first, ...rest] = same;
    return {
      ...first,
      clip: first.clip ?? rest.find((r) => r.clip)?.clip,
      camera: first.camera ?? rest.find((r) => r.camera)?.camera,
      cameraLabel: first.camera
        ? first.cameraLabel
        : (rest.find((r) => r.camera)?.cameraLabel ?? first.cameraLabel),
      sources: [...new Set(same.flatMap((s) => s.sources))],
      aliases: [...(first.aliases ?? []), ...rest.flatMap((r) => [r.id, ...(r.aliases ?? [])])],
      description: first.description ?? rest.find((r) => r.description)?.description,
      // A ring noticed by either producer makes it a doorbell moment.
      category: same.some((s) => s.category === "doorbell") ? "doorbell" : first.category,
      extra: [
        ...(first.extra ?? []),
        ...rest.map((r) => ({ start: r.start, title: r.title, description: r.description })),
      ],
      ...descriptionMedia(same),
    };
  });
}

const NEST_CLIP = "media-source://nest/";

/** The Nest event an AI event is about: its token, or the token in its clip's path. */
const nestToken = (e: ReelEvent) =>
  e.nestToken ??
  (e.clip?.path.startsWith(NEST_CLIP) ? e.clip.path.slice(e.clip.path.lastIndexOf("/") + 1) : "");

/**
 * Nest event rows (§3.2) take the AI text about their own clip, by event token: exact, never
 * by time, since a ring and the person seen before it are separate Nest events.
 */
function joinNest(events: ReelEvent[]): { nest: ReelEvent[]; others: ReelEvent[] } {
  const rows = events.filter((e) => e.provider === "nest");
  if (!rows.length) return { nest: [], others: events };
  const byToken = new Map<string, ReelEvent>();
  for (const row of rows) for (const token of row.aliases ?? []) byToken.set(token, row);
  const joined = new Map<ReelEvent, ReelEvent[]>();
  const others: ReelEvent[] = [];
  for (const e of events) {
    if (e.provider === "nest") continue;
    const row = AI_PROVIDERS.includes(e.provider) ? byToken.get(nestToken(e)) : undefined;
    if (row) joined.set(row, [...(joined.get(row) ?? []), e]);
    else others.push(e);
  }
  const nest = rows.map((row) => {
    const texts = joined.get(row)?.sort((a, b) => a.start - b.start);
    if (!texts) return row;
    const merged = mergeGroup(row, texts);
    // What Nest reported wins over a guess: a ring stays a doorbell moment, and a person or
    // motion row doesn't become one because LLM Vision calls every Nest clip a doorbell.
    // A more specific AI category (a package, say) still names a person or motion row.
    if (row.category === "doorbell") return { ...merged, category: "doorbell" as const };
    const specific = (c: ReelEvent["category"]) => c !== "doorbell" && !VAGUE.includes(c);
    if (specific(merged.category)) return merged;
    // The earliest text guessed: a later, more specific one still names the row.
    return {
      ...merged,
      category: texts.find((t) => specific(t.category))?.category ?? row.category,
    };
  });
  return { nest, others };
}

export function mergeEvents(events: ReelEvent[], opts: MergeOptions): ReelEvent[] {
  const { nest, others } = joinNest(events);
  return [...nest, ...mergeTimed(others, opts)];
}

function mergeTimed(events: ReelEvent[], opts: MergeOptions): ReelEvent[] {
  // AI text about a Nest event may have no camera yet (its device not found): it still
  // collapses with the other producer's text about the same event.
  const ai = events.filter(
    (e) => AI_PROVIDERS.includes(e.provider) && (!!e.camera || !!nestToken(e)),
  );
  const collapsed = collapseSameClip([...ai].sort((a, b) => a.start - b.start));
  const texts = collapsed.filter(isText);
  const media = events.filter(isMedia);
  const rest = [
    ...events.filter((e) => !ai.includes(e) && !isMedia(e)),
    ...collapsed.filter((e) => !isText(e)),
  ];

  const mediaByCamera = new Map<string, ReelEvent[]>();
  for (const m of media) {
    if (!m.camera) continue; // unmapped reviews can't match AI events, but still show below
    const list = mediaByCamera.get(m.camera) ?? [];
    list.push(m);
    mediaByCamera.set(m.camera, list);
  }

  const assigned = new Map<ReelEvent, ReelEvent[]>();
  const unmatchedTexts: ReelEvent[] = [];

  for (const t of texts) {
    let best: ReelEvent | undefined;
    let bestDistance = Infinity;
    for (const m of mediaByCamera.get(t.camera!) ?? []) {
      const end = m.end ?? opts.now;
      if (t.start < m.start - opts.before || t.start > end + opts.after) continue;
      const distance = Math.abs(t.start - m.start);
      if (distance < bestDistance) {
        best = m;
        bestDistance = distance;
      }
    }
    if (best) {
      const list = assigned.get(best) ?? [];
      list.push(t);
      assigned.set(best, list);
    } else {
      unmatchedTexts.push(t);
    }
  }

  const aiCameras = new Set(texts.map((t) => t.camera!));
  const grace = opts.graceSeconds ?? 180;
  const out: ReelEvent[] = [...rest, ...unmatchedTexts];

  for (const m of media) {
    const group = assigned.get(m);
    if (group) {
      out.push(mergeGroup(m, group));
      continue;
    }
    if (!opts.showUnmatched) continue;
    // A review Frigate's GenAI flagged is never hidden as unconfirmed.
    if (
      opts.hideUnconfirmed &&
      !m.threat &&
      !!m.camera &&
      aiCameras.has(m.camera) &&
      (m.end ?? opts.now) < opts.now - grace
    ) {
      continue;
    }
    out.push(m);
  }

  return out;
}
