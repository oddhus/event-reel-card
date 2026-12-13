import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { formatDay } from "../core/time";
import { searchArchive } from "../core/archive";
import type { ArchiveFilter, ArchiveRow } from "../core/archive";
import { CATEGORY_ORDER } from "../core/filters";
import type { ReelEvent } from "../types";
import type { CardView } from "./view";
import { time } from "./view";

export type ArchiveState = {
  days: number;
  filter: ArchiveFilter;
  rows: ArchiveRow[];
  status: "loading" | "ready" | "error";
  limited: boolean;
  count: number;
};
export type ArchiveControls = {
  state?: ArchiveState;
  toggle(): void;
  load(days: number): void;
  filter(change: Partial<ArchiveFilter>): void;
  more(): void;
  open(event: ReelEvent): void;
};

export function renderArchive(view: CardView) {
  const controls = view.archive;
  const state = controls?.state;
  if (!state) return nothing;
  const { filter, rows } = state;
  const t = view.t;
  const matches = searchArchive(rows, filter);
  const cameras = new Map(rows.filter((r) => r.camera).map((r) => [r.camera, r.name]));
  if (filter.camera && !cameras.has(filter.camera))
    cameras.set(filter.camera, view.cameraNames.get(filter.camera) ?? filter.camera);
  const select = (key: Exclude<keyof ArchiveFilter, "query">, options: [string, string][]) =>
    html` <select
      aria-label=${t("archive." + key)}
      @change=${(e: Event) => controls.filter({ [key]: (e.target as HTMLSelectElement).value })}
    >
      <option value="" .selected=${live(!filter[key])}>${t("archive." + key)}</option>
      ${options.map(([id, label]) => html`<option value=${id} .selected=${live(id === filter[key])}>${label}</option>`)}
    </select>`;
  return html`<section
    class="archive"
    aria-label=${t("archive.title")}
    @keydown=${(e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        controls.toggle();
      }
    }}
  >
    <div class="archive-fields">
      <input
        type="search"
        aria-label=${t("archive.title")}
        placeholder=${t("archive.placeholder")}
        .value=${live(filter.query)}
        @input=${(e: Event) => controls.filter({ query: (e.target as HTMLInputElement).value })}
      />
      <select
        aria-label=${t("archive.range")}
        @change=${(e: Event) => controls.load(Number((e.target as HTMLSelectElement).value))}
      >
        ${[1, 7, 14, 30].map((days) => html`<option value=${days} .selected=${live(days === state.days)}>${days === 1 ? t("archive.day") : t("archive.days", { days })}</option>`)}
      </select>
      ${select(
        "camera",
        [...cameras].sort((a, b) => a[1].localeCompare(b[1])),
      )}
      ${select(
        "category",
        CATEGORY_ORDER.map((id) => [id, t("category." + id)]),
      )}
      ${select(
        "analysis",
        ["ok", "failed", "none"].map((id) => [id, t("archive.analysis." + id)]),
      )}
      ${select(
        "origin",
        ["trigger", "nest", "service"].map((id) => [id, t("archive.origin." + id)]),
      )}
    </div>
    <div class="archive-info" role="status">
      ${state.status === "loading" ? t("loading") : state.status === "error" ? t("archive.error") : t("archive.matches", { count: matches.length })}
      ${state.limited ? t("archive.limit") : nothing}
    </div>
    ${state.status === "error" ? html`<button class="linkish" @click=${() => controls.load(state.days)}>${t("archive.retry")}</button>` : nothing}
    <div class="archive-results">
      ${matches.slice(0, state.count).map(
        ({ event: e, name }) =>
          html`<button class="archive-result" @click=${() => controls.open(e)}>
            <span
              >${[formatDay(e.start, view.timeOpts), time(view, e.start), name, e.analysis ? t("archive.analysis." + e.analysis) : undefined].filter(Boolean).join(" · ")}</span
            >
            <strong>${e.title}</strong>
            ${e.description && e.description !== e.title ? html`<span>${e.description}</span>` : nothing}
          </button>`,
      )}
      ${matches.length > state.count ? html`<button class="linkish" @click=${() => controls.more()}>${t("archive.more")}</button>` : nothing}
    </div>
  </section>`;
}
