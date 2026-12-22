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

const isText = (e: ReelEvent): e is ReelEvent & { camera: string } =>
  AI_PROVIDERS.includes(e.provider) && !!e.camera;
const isMedia = (e: ReelEvent) => e.provider === "frigate";

const VAGUE: Category[] = ["motion", "custom"];

/** Whether an event has a description or a title of its own (a failed analysis has neither). */
const hasContent = (e: ReelEvent) => !!e.description || (!!e.title && !e.genericTitle);

const isRing = (e: ReelEvent) => e.category === "doorbell";

/** The first text whose title says something; a ring says more than "Person at …". */
const titledText = (texts: ReelEvent[]) =>
  texts.find((t) => isRing(t) && t.title) ?? texts.find((t) => t.title);

/** The text that names the row: the earliest with content, else one with a generated title. */
const leadText = (texts: ReelEvent[]) => texts.find(hasContent) ?? titledText(texts) ?? texts[0];

/**
 * The event whose title the row shows: `named`, unless it has only a generated title (or
 * none) and a text without content has a better one, such as "The doorbell rang at …" on a
 * doorbell moment. A title an AI wrote stays with its own description.
 */
function titleSource(named: ReelEvent, category: Category, texts: ReelEvent[]): ReelEvent {
  if (named.title && !named.genericTitle) return named;
  const bare = texts.filter((t) => t.title && !hasContent(t));
  const ring = category === "doorbell" ? bare.find(isRing) : undefined;
  return ring ?? (named.title ? named : (bare.at(0) ?? named));
}

/** Whether a ring makes the row a doorbell moment: one that no text before it describes. */
const isRingMoment = (texts: ReelEvent[]) => {
  const named = texts.findIndex(hasContent);
  return texts.slice(0, named < 0 ? undefined : named + 1).some(isRing);
};

/** Whether a text adds nothing to a row that has this title and shows the text `shown`. */
const repeatsRow = (t: ReelEvent, title: string, shown?: ReelEvent) =>
  !hasContent(t) &&
  !t.selectedFrame &&
  t.title === title &&
  t.analysis === shown?.analysis &&
  t.origin === shown?.origin;

/** The other texts, for the detail, without those that have no words or only repeat the row. */
const extraTexts = (texts: ReelEvent[], title: string, shown?: ReelEvent) =>
  texts
    .filter((t) => t !== shown && (!!t.title || !!t.description) && !repeatsRow(t, title, shown))
    .map(extraText);

function extraText({ start, title, description, analysis, origin, selectedFrame }: ReelEvent) {
  return { start, title, description, analysis, origin, selectedFrame };
}

/** Keep metadata and still priority tied to the AI text the row shows (`lead`), if any. */
function descriptionMedia(lead: ReelEvent | undefined, texts: ReelEvent[], media?: ReelEvent) {
  const selected = lead?.selectedFrame;
  const stills = [...(media?.thumbnail ?? []), ...texts.flatMap((t) => t.thumbnail ?? [])];
  return {
    analysis: lead?.analysis,
    origin: lead?.origin,
    selectedFrame: selected,
    thumbnail: selected
      ? [selected.image, ...stills.filter((m) => m.path !== selected.image.path)]
      : stills,
  };
}

/**
 * One row from a media event and the AI texts about it, in time order. `matched` are the
 * events that matched the media by time: a late text that only shares a Nest clip with one of
 * them doesn't stretch the row.
 */
function mergeGroup(media: ReelEvent, texts: ReelEvent[], matched = texts): ReelEvent {
  const best = leadText(texts);
  // When no AI text says anything but the media does (Frigate's own summary, what Nest
  // reported), the media keeps its title and category, and the texts only show in the detail.
  const lead = hasContent(best) || !hasContent(media) ? best : undefined;
  const category = isRingMoment(texts) ? "doorbell" : (lead ?? media).category;
  const titled = titleSource(lead?.title ? lead : media, category, texts);
  // A text without content under the media's own title (a failed analysis of a Nest ring) has
  // only its outcome to add, which the row shows, unless its description is the media's.
  const shown =
    lead ?? (media.description ? undefined : texts.find((t) => t.title === titled.title));
  const extra = [
    // A threat level comes with Frigate's own summary, which explains it: keep that text
    // when the AI text replaces it (without a description, the row falls back to it).
    ...(media.threat && media.description && lead?.description
      ? [{ start: media.start, title: media.title, description: media.description }]
      : []),
    ...extraTexts(texts, titled.title, shown),
  ].sort((a, b) => a.start - b.start);
  return {
    ...media,
    sources: [...new Set([...texts.flatMap((t) => t.sources), ...media.sources])],
    aliases: [...(media.aliases ?? []), ...texts.flatMap((t) => [t.id, ...(t.aliases ?? [])])],
    start: Math.min(media.start, ...texts.map((t) => t.start)),
    // An AI moment just after the review ended must still be inside the clip.
    end: media.end === undefined ? undefined : Math.max(media.end, ...matched.map((t) => t.start)),
    title: titled.title,
    genericTitle: titled.genericTitle,
    description: lead?.description ?? media.description,
    extra: extra.length ? extra : undefined,
    category: VAGUE.includes(category) ? media.category : category,
    ...descriptionMedia(shown, texts, media),
    raw: { media: media.raw, texts: texts.map((t) => t.raw) },
  };
}

/** Rows of AI text, and the texts behind each row that stands for more than one. */
type Collapsed = { rows: ReelEvent[]; textsOf: Map<ReelEvent, ReelEvent[]> };

/**
 * Two AI producers describing the same Nest event share its clip: the earliest gives the row
 * its id and time, the earliest with content its words, and the others become extra text, so
 * a ring described twice is still one row. `textsOf` keeps the texts with their own times,
 * for a row that then joins a review with other texts.
 */
function collapseSameClip(texts: ReelEvent[]): Collapsed {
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
  const textsOf = new Map<ReelEvent, ReelEvent[]>();
  const rows = out.map((t) => {
    const key = keyOf(t);
    const found = key ? (byClip.get(key) ?? []) : [];
    if (found.length < 2) return t;
    // A ring noticed by either producer makes it a doorbell moment, whoever describes it.
    // Texts without content keep their category, which tells a ring from the rest.
    const same = found.some(isRing)
      ? found.map((s) => (hasContent(s) ? { ...s, category: "doorbell" as const } : s))
      : found;
    const [first, ...rest] = same;
    const lead = leadText(same);
    const titled = titleSource(lead, lead.category, same);
    const extra = extraTexts(same, titled.title, lead);
    const row = {
      ...first,
      clip: first.clip ?? rest.find((r) => r.clip)?.clip,
      camera: first.camera ?? rest.find((r) => r.camera)?.camera,
      cameraLabel: first.camera
        ? first.cameraLabel
        : (rest.find((r) => r.camera)?.cameraLabel ?? first.cameraLabel),
      sources: [...new Set(same.flatMap((s) => s.sources))],
      aliases: [...(first.aliases ?? []), ...rest.flatMap((r) => [r.id, ...(r.aliases ?? [])])],
      title: titled.title,
      genericTitle: titled.genericTitle,
      description: lead.description,
      category: VAGUE.includes(lead.category) ? first.category : lead.category,
      extra: extra.length ? extra : undefined,
      ...descriptionMedia(lead, same),
    };
    textsOf.set(row, same);
    return row;
  });
  return { rows, textsOf };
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
      category: texts.find((t) => hasContent(t) && specific(t.category))?.category ?? row.category,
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
  const { rows: collapsed, textsOf } = collapseSameClip([...ai].sort((a, b) => a.start - b.start));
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
    for (const m of mediaByCamera.get(t.camera) ?? []) {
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

  const aiCameras = new Set(texts.map((t) => t.camera));
  const grace = opts.graceSeconds ?? 180;
  const out: ReelEvent[] = [...rest, ...unmatchedTexts];

  for (const m of media) {
    const group = assigned.get(m);
    if (group) {
      out.push(
        mergeGroup(
          m,
          group.flatMap((t) => textsOf.get(t) ?? [t]).sort((a, b) => a.start - b.start),
          group,
        ),
      );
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
