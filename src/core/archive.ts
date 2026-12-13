import type { ReelEvent, Localize } from "../types";
import { cameraKey } from "./filters";
import { objectLabel } from "../i18n";

export type ArchiveFilter = {
  query: string;
  camera: string;
  category: string;
  analysis: string;
  origin: string;
};

export type ArchiveRow = { event: ReelEvent; camera: string; name: string; text: string };
export const emptyArchiveFilter = (): ArchiveFilter => ({
  query: "",
  camera: "",
  category: "",
  analysis: "",
  origin: "",
});

const fold = (s: string) => s.normalize("NFC").toLowerCase();

/** Index only visible metadata, never raw responses, clip tokens or media paths. */
export function archiveRows(
  events: ReelEvent[],
  nameFor: (event: ReelEvent) => string | undefined,
  t: Localize,
): ArchiveRow[] {
  return events.map((event) => {
    const name = nameFor(event) ?? event.camera ?? event.cameraLabel ?? "";
    const text = fold(
      [
        name,
        event.title,
        event.description,
        event.category,
        t("category." + event.category),
        ...(event.labels ?? []).flatMap((label) => [label, objectLabel(t, label)]),
      ]
        .filter(Boolean)
        .join(" "),
    );
    return { event, camera: cameraKey(event) ?? "", name, text };
  });
}

export function searchArchive(rows: ArchiveRow[], filter: ArchiveFilter) {
  const words = fold(filter.query).split(/\s+/).filter(Boolean);
  return rows.filter(
    ({ event, camera, text }) =>
      (!filter.camera || filter.camera === camera) &&
      (!filter.category || filter.category === event.category) &&
      (!filter.analysis || filter.analysis === event.analysis) &&
      (!filter.origin || filter.origin === event.origin) &&
      words.every((word) => text.includes(word)),
  );
}
