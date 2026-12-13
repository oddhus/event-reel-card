import { LitElement, html, nothing } from "lit";
import { normalizeConfig } from "./config";
import type { CardConfig, NormalizedConfig } from "./config";
import { buildCameraRegistry, frigateSignature } from "./core/cameras";
import type { CameraRegistry } from "./core/cameras";
import { detectCapabilities, providerStatus } from "./core/capabilities";
import type { Capabilities } from "./core/capabilities";
import { findEvent, parseReelParam } from "./core/deeplink";
import { scrollEdges } from "./core/overflow";
import { allItemEvents, allOf, attachedEvents, isUnreviewed, visibleRows } from "./core/filters";
import type { FilterState } from "./core/filters";
import { groupTimeline } from "./core/grouping";
import type { TimelineItem } from "./core/grouping";
import { Loader } from "./core/loader";
import { MediaResolver } from "./core/media";
import { mergeEvents } from "./core/merge";
import { nextPreviewDue, withRecordedMedia } from "./core/recorded";
import { nearestItem, timeAt } from "./core/strip";
import { contextBands, historyTransitions, inAnyBand, mergeTransitions } from "./core/context";
import type { ContextBand, Transition } from "./core/context";
import {
  PRESENCE_GRACE,
  computePresence,
  pastDayTakesLive,
  presenceEntities,
  presenceFetchStart,
  whileNobodyHome,
} from "./core/presence";
import type { Presence } from "./core/presence";
import { browserTimeZone, computeRange, dayKey, dayRange, shiftDay } from "./core/time";
import type { TimeFormatOptions } from "./core/time";
import type { Category } from "./types";
import type { HomeAssistant } from "./ha-types";
import { getLocalize, resolveLanguage } from "./i18n";
import { createEntityProvider, latestEntityChangeBefore } from "./providers/entity";
import {
  createNestEventProvider,
  latestNestBefore,
  nestEntitiesSignature,
  nestEventsChanged,
} from "./providers/nest";
import { archiveRows, emptyArchiveFilter } from "./core/archive";
import { renderArchive } from "./ui/archive";
import type { ArchiveState, ArchiveControls } from "./ui/archive";
import {
  createEventReelProvider,
  latestEventReelBefore,
  fetchArchive,
} from "./providers/eventreel";
import {
  frigateProvider,
  latestReviewBefore,
  markReviewed,
  probeRangePreview,
} from "./providers/frigate";
import {
  createLlmVisionProvider,
  latestLlmVisionBefore,
  timelineChanged,
} from "./providers/llmvision";
import { styles } from "./styles";
import type { Localize, Provider, ProviderContext, ReelEvent, TimeRange } from "./types";
import { cappedNote, renderEmpty, renderList } from "./ui/list";
import {
  renderDayNav,
  renderLegend,
  renderStrip,
  renderToolbar,
  renderWarnings,
} from "./ui/toolbar";
import type { CardView } from "./ui/view";
import "./editor";
import "./ui/player";
import "./ui/preview";
import "./ui/strip";

export type { CardConfig as EventReelCardConfig };

type ProviderType = "entity" | "llmvision" | "event_reel" | "frigate" | "nest";

/** Overridable clock (epoch seconds), for the dev harness. */
export const clock = { now: () => Date.now() / 1000 };

/** The options that change what is fetched; everything else only needs a recompute. */
const dataKey = (c: NormalizedConfig) =>
  JSON.stringify([
    c.entities,
    c.llmvision,
    c.event_reel,
    { ...c.frigate, show_unmatched: 0, hide_unconfirmed: 0, clip_padding: 0 },
    c.nest,
    c.range,
    c.cameraAliases,
    c.maxEvents,
    c.refreshInterval,
    c.language,
    c.context,
    c.presence,
  ]);

/** Seconds before a provider that hasn't answered is shown as unavailable. */
const FETCH_TIMEOUT = 20;

/** Milliseconds a new view waits for every provider before showing the ones that answered. */
const FIRST_PAINT_WAIT = 1500;

/** Seconds a deep link waits for a slow provider before the card says it wasn't found. */
const LINK_WAIT = 60;

/** Seconds a live state change is kept while waiting for the logbook to return it. */
const LIVE_GRACE = 120;

/** The same state change seen live (from hass) and from the logbook. */
const sameChange = (a: ReelEvent, b: ReelEvent) =>
  a.entityId === b.entityId && a.state === b.state && Math.abs(a.start - b.start) < 2;

export class EventReelCard extends LitElement {
  static override properties = {
    _archive: { state: true },
    _items: { state: true },
    _openId: { state: true },
    _openGroups: { state: true },
    _errors: { state: true },
    _loaded: { state: true },
    _config: { state: true },
    _filter: { state: true },
    _highlight: { state: true },
    _notice: { state: true },
    _lastEarlier: { state: true },
    _day: { state: true },
    _partial: { state: true },
    _stripCursor: { state: true },
  };

  declare _archive?: ArchiveState;
  private _archiveToken = 0;
  private _archiveTimer?: number;
  private _archiveTarget?: string;
  private _archiveOpen?: string;
  declare _items: TimelineItem[];
  declare _openId?: string;
  declare _openGroups: Set<string>;
  declare _errors: Map<string, "unavailable" | "missing">;
  declare _loaded: boolean;
  declare _config?: NormalizedConfig;
  declare _filter: FilterState;
  declare _highlight?: string;
  declare _notice?: string;
  /** Time of the newest event before the range, shown when the range is empty. */
  declare _lastEarlier?: number;
  /** The calendar day shown (YYYY-MM-DD); undefined shows the configured range up to now. */
  declare _day?: string;
  /** Some provider hasn't answered yet in this view. */
  declare _partial: boolean;
  /** The row last picked on the day strip; unlike the highlight, it doesn't fade. */
  declare _stripCursor?: string;

  private _hass?: HomeAssistant;
  private _cameras?: CameraRegistry;
  private _caps?: Capabilities;
  /** Whether the Frigate integration serves time-range previews; asked once per card. */
  private _rangePreview = false;
  private _rangePreviewAsked = false;
  private _results = new Map<string, ReelEvent[]>();
  private _live: ReelEvent[] = [];
  private _range?: TimeRange;
  private _resolver = new MediaResolver(() => this._hass);
  private _entity = createEntityProvider();
  private _providers: Provider[] = [
    this._entity,
    createLlmVisionProvider(),
    createEventReelProvider(),
    frigateProvider,
    createNestEventProvider(),
  ];
  private _localize: Localize = getLocalize("en");
  private _language = "en";
  private _started = false;
  private _timer?: number;
  /** Runs `_recompute` when a held-back preview is due (§3.5). */
  private _previewTimer?: number;
  /** The due time the preview timer last fired for. */
  private _previewFired?: number;
  private _debounce = new Map<string, number>();
  private _unsubs: (() => void)[] = [];
  private _subscribed = new Set<string>();
  /** Last rendered object per event id, reused while the content is unchanged. */
  private _stable = new Map<string, { sig: string; event: ReelEvent }>();
  private _loader = new Loader<{ events: ReelEvent[]; range: TimeRange }>(
    {
      result: (type, { events, range }) => this._onResult(type, events, range),
      error: (type, reason) => this._onError(type, reason),
      settled: () => this._schedulePublish(),
      again: (type) => this._refresh([type]),
    },
    FETCH_TIMEOUT * 1000,
  );
  /** The current view hasn't been published yet; the previous items stay up meanwhile. */
  private _waiting = true;
  private _firstPaintDue = false;
  private _firstPaintTimer?: number;
  private _publishQueued = false;
  /** Events marked reviewed here, shown as reviewed until Frigate reports it too. */
  private _reviewed = new Set<string>();
  private _pendingLink?: string;
  /** When the pending link was read (performance.now()). */
  private _linkSince = 0;
  private _handledLink?: string;
  private _lastEarlierAt = -Infinity;
  /** State changes of the context entities in view, oldest first (§5.6). */
  private _context = new Map<string, Transition[]>();
  private _contextToken = 0;
  /** The entities of the last history fetch, which live changes are read for. */
  private _historyIds: string[] = [];
  /** Who was home over the view, from the last render (§5.10). */
  private _presence?: Presence;
  /** `frigateSignature` of the states the registry was built from. */
  private _frigateSig = "";
  /** Sources that appeared after the view started and haven't answered yet. */
  private _appearing = new Set<string>();
  /** The bands of the last render, for the rows' edges. */
  private _bands: ContextBand[] = [];
  private _highlightTimer?: number;
  private _lastStripScroll = 0;
  private _lastStripItem?: string;
  private _hadItems = false;
  private _lastEarlierToken = 0;
  /** Names of cameras seen in the camera menu, for keeping the active one listed. */
  private _cameraNames = new Map<string, string>();
  private _stickyObserver?: ResizeObserver;
  /** The chip bar whose scroll edges are tracked, and what tracks them. */
  private _chipbar?: { el: HTMLElement; observer: ResizeObserver; onScroll: () => void };
  /** A burst member or attached change opened by a deep link, highlighted as a step. */
  private _linkedEvent?: string;
  /** The linked change has been shown on its camera row once, so closing that row sticks. */
  private _linkedFollowed = false;
  /**
   * The last row opened or linked to. The list reaches it past `max_events`, so it doesn't
   * vanish when it closes or newer events push it down; a day switch clears it.
   */
  private _reach?: string;

  constructor() {
    super();
    this._items = [];
    this._openGroups = new Set();
    this._errors = new Map();
    this._loaded = false;
    this._partial = true;
    this._filter = { categories: new Set() };
  }

  // ----- HA card API -----

  setConfig(config: CardConfig): void {
    const prev = this._config;
    const next = normalizeConfig(config);
    this._config = next;
    if (!next.search || !next.dayNavigation || !next.event_reel.enabled) this._closeArchive();
    this._updateLanguage();
    if (
      !prev ||
      prev.filters !== next.filters ||
      JSON.stringify(prev.defaultFilters) !== JSON.stringify(next.defaultFilters)
    ) {
      const { categories, cameras, unreviewed } = next.defaultFilters;
      this._filter = { categories: new Set(categories), cameras, unreviewed };
    }
    // Band keys are positions in `context`; picked ones mean something else after a change.
    else if (prev && JSON.stringify(prev.context) !== JSON.stringify(next.context)) {
      this._filter = { ...this._filter, bands: undefined };
    }
    // A change to `presence` changes who counts as home, so the "nobody home" pick goes too.
    if (prev && JSON.stringify(prev.presence) !== JSON.stringify(next.presence)) {
      this._filter = { ...this._filter, nobodyHome: undefined };
    }
    const leaveDay = !next.dayNavigation && this._day !== undefined;
    if (leaveDay) this._setDay(undefined);
    if (!this._started) return;
    // The editor calls this on every keystroke; only refetch when the data would differ.
    if (prev && !leaveDay && dataKey(prev) === dataKey(next)) {
      this._recompute();
      this.requestUpdate();
      return;
    }
    this._stop();
    this._results.clear();
    this._live = [];
    this._maybeStart();
  }

  set hass(hass: HomeAssistant) {
    const prev = this._hass;
    this._hass = hass;
    if (this._updateLanguage()) {
      this.requestUpdate();
      // Frigate titles are localized when fetched; fetch them again in the new language.
      if (this._started) this._debouncedRefresh("frigate", 0);
    }
    if (!this._config) return;
    if (!this._started) {
      this._maybeStart();
      return;
    }
    if (!prev) return;
    const frigateChanged = this._frigateCamerasChanged(prev, hass);
    // Nest registers no services, so it is noticed when it joins the loaded components.
    const nestLoaded =
      prev.config.components.includes("nest") !== hass.config.components.includes("nest");
    if (
      prev.entities !== hass.entities ||
      prev.services !== hass.services ||
      frigateChanged ||
      nestLoaded
    ) {
      // An integration may show up after the card started (a cold load, HA restarting), or
      // go away: fetch from it, or drop its rows, now rather than on the next refresh.
      const before = this._activeTypes();
      this._buildRegistry();
      const after = this._activeTypes();
      const appeared = after.filter((type) => !before.includes(type));
      const gone = before.filter((type) => !after.includes(type));
      // "Loading…" until a new source answers, rather than "No events" on an empty list.
      for (const type of appeared) this._appearing.add(type);
      if (gone.includes("event_reel")) this._closeArchive();
      for (const type of gone) this._appearing.delete(type); // skipped: no answer comes
      if (appeared.length || gone.length) this._refresh([...appeared, ...gone]);
      // Cameras added or removed while Frigate stays: fetch again, once they settle.
      if (frigateChanged && before.includes("frigate") && after.includes("frigate")) {
        this._debouncedRefresh("frigate", 2000);
      }
      // A person added or restored with `presence: true`: read their history now.
      if (this._range && this._config.presence && !this._config.presence.people.length) {
        const ids = this._historyEntities();
        if (ids.join() !== this._historyIds.join())
          void this._fetchContext(this._range, clock.now());
      }
    }

    this._liveContext(prev, hass);
    const ctx = this._ctx();
    const live = this._entity.live!(prev, hass, ctx);
    if (live.length) {
      this._live = [...this._live, ...live];
      this._recompute();
    }
    if (this._status("llmvision") === "active" && timelineChanged(prev, hass)) {
      this._debouncedRefresh("llmvision", 2000);
    }
    // A trigger, or Nest event entities that arrived after the first fetch.
    if (
      this._status("nest") === "active" &&
      (nestEventsChanged(prev, hass) ||
        (prev.entities !== hass.entities &&
          nestEntitiesSignature(prev) !== nestEntitiesSignature(hass)))
    ) {
      this._debouncedRefresh("nest", 1000);
    }
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  getCardSize(): number {
    return 6;
  }

  getGridOptions() {
    return { columns: "full", rows: "auto", min_columns: 6 };
  }

  static getConfigElement(): HTMLElement {
    return document.createElement("event-reel-card-editor");
  }

  /** Suggests locks, door sensors and people that exist on this install. */
  static getStubConfig(hass?: HomeAssistant): Partial<CardConfig> {
    if (!hass) return {};
    const ids = Object.keys(hass.states).sort();
    const pick = (pred: (id: string) => boolean) => ids.filter(pred).slice(0, 3);
    const doorClass = (id: string) =>
      ["door", "garage_door"].includes(String(hass.states[id].attributes.device_class));
    const entities = [
      ...pick((id) => id.startsWith("lock.")),
      ...pick((id) => id.startsWith("binary_sensor.") && doorClass(id)),
      ...pick((id) => id.startsWith("person.")),
    ];
    const components = hass.config.components;
    // A Nest home without Frigate gets its camera events as rows; with Frigate, Nest only
    // adds doorbell clips to AI text, as before.
    const nestRows = components.includes("nest") && !components.includes("frigate");
    return {
      ...(entities.length ? { entities } : {}),
      ...(nestRows ? { nest: { events: true } } : {}),
    };
  }

  // ----- lifecycle -----

  override connectedCallback() {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this._onVisibility);
    window.addEventListener("location-changed", this._readDeepLink);
    window.addEventListener("hashchange", this._readDeepLink);
    window.addEventListener("popstate", this._readDeepLink);
    this._readDeepLink();
    this._maybeStart();
    // Moved in the page (edit mode, a sections drag): watch the chip bar again.
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this._onVisibility);
    window.removeEventListener("location-changed", this._readDeepLink);
    window.removeEventListener("hashchange", this._readDeepLink);
    window.removeEventListener("popstate", this._readDeepLink);
    window.clearTimeout(this._highlightTimer);
    this._stickyObserver?.disconnect();
    this._stickyObserver = undefined;
    this._unwatchChipbar();
    this._stop();
  }

  private _onVisibility = () => {
    if (document.visibilityState === "visible" && this._started) this._refresh();
  };

  private _maybeStart() {
    if (this._started || !this.isConnected || !this._hass || !this._config) return;
    this._started = true;
    this._newView();
    this._buildRegistry();
    this._ensureSubscriptions();
    this._timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      // A past day rarely changes (push updates still refresh it); re-render so its label
      // follows the date, such as "Yesterday" after midnight.
      if (this._day) this.requestUpdate();
      else this._refresh();
    }, this._config.refreshInterval * 1000);
    this._refresh();
  }

  private _stop() {
    this._closeArchive();
    this._archiveTarget = undefined;
    this._started = false;
    this._loader.reset(); // answers to requests made before this are dropped
    window.clearTimeout(this._firstPaintTimer);
    window.clearInterval(this._timer);
    window.clearTimeout(this._previewTimer);
    for (const id of this._debounce.values()) window.clearTimeout(id);
    this._debounce.clear();
    for (const u of this._unsubs) u();
    this._unsubs = [];
    this._subscribed.clear();
  }

  /** Subscribes to push updates for providers that are active now (they may appear late). */
  private _ensureSubscriptions() {
    if (!this._started) return;
    for (const p of this._providers) {
      if (!p.subscribe || this._subscribed.has(p.type)) continue;
      if (this._status(p.type as ProviderType) !== "active") continue;
      this._subscribed.add(p.type);
      this._unsubs.push(p.subscribe(this._ctx(), () => this._debouncedRefresh(p.type, 1500)));
    }
  }

  // ----- data -----

  private _updateLanguage(): boolean {
    const lang = resolveLanguage(
      this._config?.language ?? "auto",
      this._hass?.locale?.language ?? this._hass?.language,
    );
    if (lang === this._language) return false;
    this._language = lang;
    this._localize = getLocalize(lang);
    return true;
  }

  private _tz(): string {
    const server = this._hass?.config?.time_zone;
    if (this._hass?.locale?.time_zone === "local" || !server) return browserTimeZone();
    return server;
  }

  private _timeOpts(): TimeFormatOptions {
    return {
      language: this._hass?.locale?.language || this._language,
      timeZone: this._tz(),
      timeFormat: this._hass?.locale?.time_format,
    };
  }

  private _buildRegistry() {
    if (!this._hass || !this._config) return;
    this._cameras = buildCameraRegistry({
      states: this._hass.states,
      entities: this._hass.entities ?? {},
      aliases: this._config.cameraAliases,
    });
    this._caps = detectCapabilities(this._hass, this._cameras);
    this._frigateSig = frigateSignature(this._hass.states);
    if (!this._rangePreviewAsked && this._status("frigate") === "active") {
      this._rangePreviewAsked = true;
      void probeRangePreview(this._hass).then((yes) => {
        // No answer (HA restarting, say): ask again when the registry is next built.
        if (yes === undefined) this._rangePreviewAsked = false;
        if (!yes) return;
        this._rangePreview = true;
        // A removed card keeps the answer for when it is back, and does nothing now.
        if (this._started) this._recompute();
      });
    }
  }

  private _ctx(now = clock.now()): ProviderContext {
    if (!this._cameras) this._buildRegistry();
    return {
      hass: this._hass!,
      archiveLookup:
        !!this._archiveTarget || (!!this._openId && this._openId === this._archiveOpen),
      config: this._config!,
      cameras: this._cameras!,
      localize: this._localize,
      now,
    };
  }

  private _activeTypes(): ProviderType[] {
    return this._providers
      .map((p) => p.type as ProviderType)
      .filter((type) => this._status(type) === "active");
  }

  private _status(type: ProviderType) {
    if (!this._config || !this._caps) return "off" as const;
    return providerStatus(type, this._config, this._caps);
  }

  private _debouncedRefresh(type: string, ms: number) {
    window.clearTimeout(this._debounce.get(type));
    this._debounce.set(
      type,
      window.setTimeout(() => {
        this._debounce.delete(type);
        this._refresh([type]);
      }, ms),
    );
  }

  /** Starts loading every provider (or only some); each one is published as it answers. */
  private _refresh(only?: string[]): void {
    if (!this._hass || !this._config || !this._started) return;
    const now = clock.now();
    this._buildRegistry();
    const range = this._day
      ? dayRange(this._day, this._tz())
      : computeRange(this._config.range, now, this._tz());
    this._range = range;
    const ctx = this._ctx(now);
    for (const p of this._providers) {
      if (only && !only.includes(p.type)) continue;
      const type = p.type as ProviderType;
      const status = this._status(type);
      if (status === "active") {
        this._loader.load(type, async () => ({ events: await p.fetch(range, ctx), range }));
        continue;
      }
      this._results.delete(type);
      const explicit = type !== "entity" && this._config[type].explicit;
      this._setError(type, status === "missing" && explicit ? "missing" : undefined);
      this._loader.skip(type);
    }
    if (!only) void this._fetchContext(range, now);
    this._ensureSubscriptions();
  }

  /** The entities whose history the card reads: the context bands' and the people's. */
  private _historyEntities(): string[] {
    const cfg = this._config;
    if (!cfg) return [];
    // Two bands may watch one entity (an alarm panel's away and night states).
    return [
      ...new Set([
        ...cfg.context.map((c) => c.entity),
        ...(cfg.presence
          ? presenceEntities(cfg.presence, Object.keys(this._hass?.states ?? {}))
          : []),
      ]),
    ];
  }

  /**
   * History of the context and presence entities over the range, with the state at its
   * start, so a band that was already on starts at the left edge. Presence starts its grace
   * earlier (§5.10). Both are decoration: a failure keeps the previous ones and only logs.
   */
  private async _fetchContext(range: TimeRange, now: number) {
    const hass = this._hass;
    const entities = this._historyEntities();
    this._historyIds = entities;
    const token = ++this._contextToken;
    if (!hass || !entities.length) {
      this._context = new Map();
      return;
    }
    // Presence reads the grace on both sides: who just left, and who comes home just after.
    const presence = !!this._config?.presence;
    const start = presence ? presenceFetchStart(range) : range.start;
    const end = Math.min(range.end + (presence ? PRESENCE_GRACE : 0), now);
    try {
      const history = await hass.callWS<Record<string, { s: string; lu: number; lc?: number }[]>>({
        type: "history/history_during_period",
        start_time: new Date(start * 1000).toISOString(),
        end_time: new Date(end * 1000).toISOString(),
        entity_ids: entities,
        include_start_time_state: true,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: true,
      });
      if (token !== this._contextToken) return; // superseded by a newer view or refresh
      const next = new Map<string, Transition[]>();
      for (const id of entities) {
        const state = hass.states[id];
        const current = state
          ? { state: state.state, at: Date.parse(state.last_changed) / 1000 }
          : undefined;
        // Live changes newer than the answer stay until the next fetch has them.
        next.set(
          id,
          mergeTransitions(
            historyTransitions(history[id] ?? []),
            this._context.get(id) ?? [],
            current,
            range,
            !!this._day,
          ),
        );
      }
      this._context = next;
      this.requestUpdate();
    } catch (err) {
      console.debug("[event-reel] context history unavailable", err);
    }
  }

  /**
   * A context or presence entity changed: move the band's edge, or who is home, now rather
   * than on the next refresh.
   */
  private _liveContext(prev: HomeAssistant, hass: HomeAssistant) {
    if (!this._historyIds.length) return;
    // A past day takes no live changes, except presence's in the grace after its end (§5.10).
    if (
      this._day &&
      (!this._range || !pastDayTakesLive(this._range.end, clock.now(), !!this._config?.presence))
    ) {
      return;
    }
    let changed = false;
    const next = new Map(this._context);
    for (const entity of this._historyIds) {
      const before = prev.states[entity];
      const after = hass.states[entity];
      if (!after || before === after || before?.state === after.state) continue;
      const at = Date.parse(after.last_changed) / 1000;
      next.set(entity, [...(next.get(entity) ?? []), { state: after.state, at }]);
      changed = true;
    }
    if (!changed) return;
    this._context = next;
    this.requestUpdate();
  }

  /**
   * Frigate is found by its cameras' attributes, which arrive in `states` when it loads.
   * Most updates change other entities, so only changed camera states are compared, and the
   * signature is built only when one of them looks different.
   */
  private _frigateCamerasChanged(prev: HomeAssistant, hass: HomeAssistant): boolean {
    if (prev.states === hass.states) return false;
    let suspect = false;
    for (const id in hass.states) {
      if (!id.startsWith("camera.")) continue;
      const a = prev.states[id];
      const b = hass.states[id];
      if (a === b) continue;
      if (
        !a ||
        a.attributes.client_id !== b.attributes.client_id ||
        a.attributes.camera_name !== b.attributes.camera_name
      ) {
        suspect = true;
        break;
      }
    }
    if (!suspect) {
      for (const id in prev.states) {
        if (id.startsWith("camera.") && !(id in hass.states)) {
          suspect = true;
          break;
        }
      }
    }
    return suspect && frigateSignature(hass.states) !== this._frigateSig;
  }

  private _onResult(type: string, events: ReelEvent[], range: TimeRange) {
    this._appearing.delete(type);
    this._results.set(type, events);
    this._setError(type, undefined);
    // Keep live events until the logbook has them (the recorder commits with a delay).
    if (type === "entity" && !this._day) {
      this._live = this._live.filter((e) => {
        const fetched = events.find((f) => sameChange(e, f));
        // A slow actor lookup may not have answered yet: keep the actor the live row showed.
        if (fetched && !fetched.actor && e.actor) fetched.actor = e.actor;
        return e.start > range.end - LIVE_GRACE && !fetched;
      });
    }
  }

  /** A failed or slow provider keeps its last rows and gets a warning chip. */
  private _onError(type: string, reason: unknown) {
    this._appearing.delete(type);
    if (reason === "timeout") {
      console.warn(`[event-reel] ${type} did not answer within ${FETCH_TIMEOUT} s`);
    } else {
      console.warn(`[event-reel] ${type} failed`, reason);
    }
    this._setError(type, "unavailable");
  }

  private _setError(type: string, kind: "unavailable" | "missing" | undefined) {
    if (this._errors.get(type) === kind) return;
    const errors = new Map(this._errors);
    if (kind) errors.set(type, kind);
    else errors.delete(type);
    this._errors = errors;
  }

  /** Starts a new view of the data: earlier answers are dropped, and the first paint waits. */
  private _newView() {
    this._loader.reset();
    this._appearing.clear();
    this._waiting = true;
    this._partial = true;
    this._firstPaintDue = false;
    window.clearTimeout(this._firstPaintTimer);
    this._firstPaintTimer = window.setTimeout(() => {
      this._firstPaintDue = true;
      this._schedulePublish();
    }, FIRST_PAINT_WAIT);
  }

  /** Publishes once per task, so providers that answer together render once. */
  private _schedulePublish() {
    if (this._publishQueued) return;
    this._publishQueued = true;
    queueMicrotask(() => {
      this._publishQueued = false;
      this._publish();
    });
  }

  private _publish() {
    if (!this._started) return;
    const all = this._loader.settledAll(this._providers.map((p) => p.type));
    if (this._waiting) {
      // Wait briefly for every provider, so the list doesn't build up row by row.
      if (!all && !this._firstPaintDue) return;
      this._waiting = false;
      window.clearTimeout(this._firstPaintTimer);
    }
    // A source that appeared late was skipped before, so the loader counts it as settled.
    this._partial = !all || this._appearing.size > 0;
    this._loaded = true;
    this._ensureSubscriptions();
    this._recompute();
    // A pending deep link gives up once every provider has answered, or after a while (a
    // provider that timed out may still answer with the linked event).
    if (!this._loader.pending || performance.now() - this._linkSince > LINK_WAIT * 1000) {
      this._resolveDeepLink(true);
    }
  }

  /** Shows a calendar day (YYYY-MM-DD), or the configured range up to now when undefined. */
  private _showDay(day: string | undefined, archiveTarget?: string) {
    if (day === this._day) return;
    this._setDay(day);
    this._archiveTarget = archiveTarget;
    if (!this._started) return;
    this._newView();
    this._refresh();
  }

  /** Switches the day in view and clears what was shown for the previous one. */
  private _setDay(day: string | undefined) {
    this._archiveTarget = undefined;
    this._day = day;
    this._results.clear();
    this._items = [];
    this._loaded = false;
    this._openId = undefined;
    this._openGroups = new Set();
    this._highlight = undefined;
    this._stripCursor = undefined;
    this._linkedEvent = undefined;
    this._linkedFollowed = false;
    this._archiveOpen = undefined;
    this._reach = undefined;
    this._lastEarlier = undefined;
    this._hadItems = false;
    this._lastEarlierToken++; // drop a lookup made for the previous view
    this._lastEarlierAt = -Infinity;
    this._context = new Map();
    this._contextToken++; // drop a history answer for the previous view
  }

  /** Day navigation: switches the day and keeps keyboard focus in the navigation row. */
  private async _navTo(day: string | undefined) {
    this._showDay(day);
    await this.updateComplete;
    // "Today" is gone and › is disabled after returning to the live range.
    const root = this.renderRoot as ShadowRoot;
    const active = root.activeElement as HTMLButtonElement | null;
    if (!active || active.disabled) root.querySelector<HTMLElement>(".navbtn.prev")?.focus();
  }

  /** The ‹ button. It reads the date when clicked: the row may be from before midnight. */
  private _previousDay() {
    void this._navTo(shiftDay(this._day ?? dayKey(clock.now(), this._tz()), -1));
  }

  /** The › button, back to the live range after yesterday. Like ‹, it reads the date now. */
  private _nextDay() {
    if (!this._day) return;
    const next = shiftDay(this._day, 1);
    void this._navTo(next < dayKey(clock.now(), this._tz()) ? next : undefined);
  }

  private _recompute() {
    if (!this._config || !this._range || this._waiting) return;
    const byId = new Map<string, ReelEvent>();
    for (const list of this._results.values()) for (const e of list) byId.set(e.id, e);
    const fetched = this._results.get("entity") ?? [];
    for (const e of this._live) {
      if (!byId.has(e.id) && !fetched.some((f) => sameChange(e, f))) byId.set(e.id, e);
    }

    const cfg = this._config;
    const now = clock.now();
    const matched = mergeEvents([...byId.values()], {
      before: cfg.merge.before,
      after: cfg.merge.after,
      now,
      showUnmatched: cfg.frigate.show_unmatched,
      hideUnconfirmed: cfg.frigate.hide_unconfirmed,
    });
    // AI moments no review covers still have footage on a Frigate camera (§3.5).
    const cameras = this._cameras;
    const listed =
      cfg.frigate.cameras === "auto"
        ? undefined
        : new Set(cfg.frigate.cameras.map((key) => cameras?.resolve(key) ?? key));
    const recorded =
      cameras && this._status("frigate") === "active"
        ? {
            frigateOf: (key: string) =>
              !listed || listed.has(key) ? cameras.get(key)?.frigate : undefined,
            padding: cfg.frigate.clip_padding,
            now,
            previews: this._rangePreview,
          }
        : undefined;
    const merged = recorded ? withRecordedMedia(matched, recorded) : matched;
    // A preview held back until its span settles shows then, not at the next refresh.
    window.clearTimeout(this._previewTimer);
    const due = recorded ? nextPreviewDue(merged, recorded) : undefined;
    // Once per due time: a clock that stands still (the harness's ?now=) must not loop.
    if (due !== undefined && due !== this._previewFired && this._started) {
      this._previewTimer = window.setTimeout(
        () => {
          this._previewFired = due;
          this._recompute();
        },
        (due - now) * 1000 + 50,
      );
    }
    const start = this._range.start;
    // A past day ends at midnight; the live range keeps taking live events after its end.
    const end = this._day ? this._range.end : Infinity;
    // Reviews marked here stay marked until Frigate reports them as reviewed too.
    for (const e of merged) if (e.reviewed === true) this._reviewed.delete(e.id);
    const visible = this._stabilize(
      merged
        .map((e) =>
          e.reviewed === false && this._reviewed.has(e.id) ? { ...e, reviewed: true } : e,
        )
        .filter((e) => (e.end ?? e.start) >= start && e.start < end)
        .sort((a, b) => b.start - a.start),
    );
    const items = groupTimeline(visible, { window: cfg.groupingWindow, now: clock.now() });
    this._keepOpen(visible, items);
    this._items = items;
    this._resolveDeepLink();
    if (items.length) {
      this._lastEarlier = undefined;
      this._hadItems = true;
    } else if (this._loaded && !this._partial && !this._day) {
      if (this._hadItems) this._lastEarlierAt = -Infinity; // rows just aged out: ask again
      this._hadItems = false;
      void this._findLastEarlier();
    }
  }

  /** Finds the newest event before the range, for the empty state (at most every 10 min). */
  private async _findLastEarlier() {
    const hass = this._hass;
    const range = this._range;
    if (!hass || !range || !this._config || clock.now() - this._lastEarlierAt < 600) return;
    this._lastEarlierAt = clock.now();
    const token = ++this._lastEarlierToken;
    const ctx = this._ctx();
    const tasks: Promise<number | undefined>[] = [];
    if (this._status("entity") === "active") {
      tasks.push(latestEntityChangeBefore(ctx, range.start).catch(() => undefined));
    }
    if (this._status("llmvision") === "active") {
      tasks.push(
        latestLlmVisionBefore(hass, range.start, this._config.llmvision.non_camera).catch(
          () => undefined,
        ),
      );
    }
    if (this._status("event_reel") === "active") {
      tasks.push(latestEventReelBefore(hass, range.start).catch(() => undefined));
    }
    if (this._status("frigate") === "active") {
      tasks.push(latestReviewBefore(ctx, range.start).catch(() => undefined));
    }
    if (this._status("nest") === "active")
      tasks.push(Promise.resolve(latestNestBefore(hass, range.start)));
    const times = (await Promise.all(tasks)).filter((t): t is number => typeof t === "number");
    if (token !== this._lastEarlierToken || this._items.length || this._day) return; // superseded
    this._lastEarlier = times.length ? Math.max(...times) : undefined;
  }

  private _closeArchive() {
    window.clearTimeout(this._archiveTimer);
    this._archiveToken++;
    this._archive = undefined;
  }

  private async _loadArchive(days: number) {
    const token = ++this._archiveToken;
    const filter = this._archive?.filter ?? emptyArchiveFilter();
    window.clearTimeout(this._archiveTimer);
    this._archiveTimer = window.setTimeout(() => {
      if (token !== this._archiveToken || !this._archive) return;
      this._archiveToken++;
      this._archive = { ...this._archive, status: "error" };
    }, FETCH_TIMEOUT * 1000);
    this._archive = { status: "loading", filter, days, rows: [], limited: false, count: 25 };
    try {
      const { events, limited } = await fetchArchive(this._ctx(), days);
      if (token !== this._archiveToken || !this._archive) return;
      this._archive = {
        ...this._archive,
        status: "ready",
        limited,
        rows: archiveRows(events, (e) => this._cameraName(e), this._localize),
      };
    } catch {
      if (token === this._archiveToken && this._archive)
        this._archive = { ...this._archive, status: "error" };
    } finally {
      if (token === this._archiveToken) window.clearTimeout(this._archiveTimer);
    }
  }

  private _archiveControls(): ArchiveControls | undefined {
    if (
      !this._config?.search ||
      !this._config.dayNavigation ||
      this._status("event_reel") !== "active"
    )
      return undefined;
    return {
      state: this._archive,
      toggle: () => {
        const closing = !!this._archive;
        if (closing) this._closeArchive();
        else void this._loadArchive(7);
        void this.updateComplete.then(() =>
          this.renderRoot
            .querySelector<HTMLElement>(closing ? ".search-toggle" : ".archive input")
            ?.focus(),
        );
      },
      load: (days) => {
        void this._loadArchive(days);
      },
      filter: (change) => {
        if (this._archive)
          this._archive = {
            ...this._archive,
            filter: { ...this._archive.filter, ...change },
            count: 25,
          };
      },
      more: () => {
        if (this._archive) this._archive = { ...this._archive, count: this._archive.count + 25 };
      },
      open: (event) => {
        this._closeArchive();
        const range = computeRange(this._config!.range, clock.now(), this._tz());
        const day = event.start >= range.start ? undefined : dayKey(event.start, this._tz());
        this._notice = undefined;
        this._linkSince = performance.now();
        if (day !== this._day) {
          this._showDay(day, event.id);
          return;
        }
        this._archiveTarget = event.id;
        this._resolveDeepLink();
        if (this._archiveTarget) this._refresh(["event_reel"]);
      },
    };
  }

  // ----- deep links -----

  private _readDeepLink = () => {
    const id = parseReelParam(window.location);
    if (!id) {
      // The link was left; the same link can be followed again later.
      this._handledLink = undefined;
      return;
    }
    if (id === this._handledLink) return;
    this._closeArchive();
    this._archiveTarget = undefined;
    if (id !== this._pendingLink) this._linkSince = performance.now();
    this._pendingLink = id;
    this._notice = undefined;
    // Links point into the live range; leaving a past day loads it, then resolves the link.
    if (this._day) {
      this._showDay(undefined);
      return;
    }
    this._resolveDeepLink();
    // Not in the loaded data yet (e.g. a notification for a brand-new review): fetch now.
    if (this._pendingLink && this._loaded && this._started) this._refresh();
  };

  /** Drops `reel` from the URL so other views and later visits don't re-open it. */
  private _clearLinkFromUrl() {
    const url = new URL(window.location.href);
    let changed = url.searchParams.has("reel");
    url.searchParams.delete("reel");
    const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
    if (hash.has("reel")) {
      hash.delete("reel");
      url.hash = hash.toString();
      changed = true;
    }
    if (changed) history.replaceState(history.state, "", url.toString());
    this._handledLink = undefined;
  }

  /** Opens the linked event once it is loaded; gives up after a full refresh without it. */
  private _resolveDeepLink(final = false) {
    const id = this._archiveTarget ?? this._pendingLink;
    if (!id || !this._loaded) return;
    const target = findEvent(this._items.flatMap(allItemEvents), id);
    if (!target && !final) return;
    const fromArchive = !!this._archiveTarget;
    if (fromArchive) this._archiveTarget = undefined;
    else {
      this._pendingLink = undefined;
      this._clearLinkFromUrl();
    }
    if (!target) {
      this._notice = this._localize("deeplink.not_found");
      return;
    }
    this._notice = undefined;
    this._filter = { categories: new Set() };
    this._reach = target.id;
    // A new link replaces the previous one, which must not pull the view any more.
    this._linkedEvent = undefined;
    this._linkedFollowed = false;
    // A change attached to a camera row: open that row (a group expands) and point at the step.
    const host = this._items.find((i) => attachedEvents(i).includes(target));
    if (host) {
      this._linkedEvent = target.id;
      this._linkedFollowed = true;
      if (host.kind === "event") this._openId = host.event.id;
      else this._openGroups = new Set([...this._openGroups, host.id]);
      void this._scrollTo(host.id, "smooth");
      return;
    }
    const container = this._items.find((i) => i.kind !== "event" && i.events.includes(target));
    if (container?.kind === "burst") {
      // Bursts have no detail; expand the burst and point at the step.
      this._openGroups = new Set([...this._openGroups, container.id]);
      this._linkedEvent = target.id;
      void this._scrollTo(container.id, "smooth");
      return;
    }
    this._archiveOpen = fromArchive ? target.id : undefined;
    this._openId = target.id;
    // A lone change that may still move onto its camera row when the camera loads.
    if (target.nearCamera) this._linkedEvent = target.id;
    if (container) this._openGroups = new Set([...this._openGroups, container.id]);
    void this._scrollTo(target.id, "smooth", fromArchive);
  }

  /**
   * Reuses the previous object for events whose content didn't change, so open players and
   * playing previews aren't reset by every refresh.
   */
  private _stabilize(events: ReelEvent[]): ReelEvent[] {
    const next = new Map<string, { sig: string; event: ReelEvent }>();
    const out = events.map((e) => {
      const sig = JSON.stringify(e, (k, v) => (k === "raw" ? undefined : v));
      const prev = this._stable.get(e.id);
      const event = prev?.sig === sig ? prev.event : e;
      next.set(e.id, { sig, event });
      return event;
    });
    this._stable = next;
    return out;
  }

  /** Keeps an open detail open when its event merged into another or joined a camera group. */
  private _keepOpen(events: ReelEvent[], items: TimelineItem[]) {
    this._followAttached(items);
    const id = this._openId;
    if (!id) return;
    const target = events.find((e) => e.id === id) ?? events.find((e) => e.aliases?.includes(id));
    if (!target) return;
    if (target.id !== id) {
      if (this._archiveOpen === id) this._archiveOpen = target.id;
      this._openId = target.id;
    }
    const group = items.find((i) => i.kind === "camera" && i.events.includes(target));
    if (group && !this._openGroups.has(group.id)) {
      this._openGroups = new Set([...this._openGroups, group.id]);
    }
  }

  /**
   * A change that was open, in an open burst, or linked to can move onto a camera row when
   * that camera's review loads later (§5.3). Open the row it moved to instead, and show the
   * linked step there.
   */
  private _followAttached(items: TimelineItem[]) {
    const hostOf = (id: string) =>
      items.find((i) => attachedEvents(i).some((e) => e.id === id || !!e.aliases?.includes(id)));
    // A burst's row may take the one open detail only when none is open and the filter shows
    // it: a refresh must not close the clip being watched, or open a row the filter hides.
    const shown = (host: TimelineItem) =>
      this._visible(this._filter, items).list.some((i) => i.id === host.id);
    const open = (host: TimelineItem, takeDetail = true) => {
      if (host.kind === "event") {
        if (!takeDetail && (this._openId !== undefined || !shown(host))) return false;
        const already = this._openId === host.event.id;
        this._openId = host.event.id;
        return !already;
      }
      if (this._openGroups.has(host.id)) return false;
      if (!takeDetail && !shown(host)) return false;
      this._openGroups = new Set([...this._openGroups, host.id]);
      return true;
    };
    // An open row that was a single change.
    const openId = this._openId;
    const openHost = openId ? hostOf(openId) : undefined;
    if (openHost) {
      open(openHost);
      // The change has no row of its own any more: follow it once, so closing the group sticks,
      // and keep it reached, so `max_events` keeps its new row.
      if (openHost.kind !== "event") {
        this._openId = undefined;
        this._reach = openId;
      }
    }
    // An open burst some of whose changes moved onto camera rows: open those rows, and keep
    // open what is left of the burst, whose id changes when its first change moved. The
    // previous list has the burst's changes, so a row closed after the move stays closed.
    for (const id of this._openGroups) {
      if (!id.startsWith("burst:")) continue;
      const old = this._items.find((i) => i.id === id);
      if (old?.kind !== "burst") continue;
      const moved = old.events.filter((e) => hostOf(e.id));
      if (!moved.length) continue;
      const groups = new Set(this._openGroups);
      if (!items.some((i) => i.id === id)) groups.delete(id);
      for (const e of old.events) {
        const rest = items.find((i) => i.kind === "burst" && i.events.some((x) => x.id === e.id));
        if (rest) groups.add(rest.id);
      }
      this._openGroups = groups;
      for (const e of moved) {
        const host = hostOf(e.id);
        if (host) open(host, false);
      }
      // Keep the row listed under `max_events`, unless something else is already reached.
      this._reach ??= moved[0].id;
    }
    // A deep-linked step: open its row and bring it into view the first time it is on one.
    // After that, closing the row sticks, even when the row's id changes.
    const linked = this._linkedEvent;
    const linkedHost = linked && !this._linkedFollowed ? hostOf(linked) : undefined;
    if (linkedHost) {
      this._linkedFollowed = true;
      open(linkedHost);
      void this._scrollTo(linkedHost.id, "smooth");
    }
  }

  // ----- interaction -----

  private async _scrollTo(id: string, behavior: ScrollBehavior, focus = false) {
    await this.updateComplete;
    const row = this.renderRoot.querySelector<HTMLElement>(
      `button.row[data-id="${CSS.escape(id)}"]`,
    );
    if (!row) return;
    if (focus) row.focus({ preventScroll: true });
    const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "center", behavior: reduced ? "auto" : behavior });
    this._highlight = id;
    this._stripCursor = id; // the strip's arrow keys step on from the row shown last
    window.clearTimeout(this._highlightTimer);
    this._highlightTimer = window.setTimeout(() => (this._highlight = undefined), 2000);
  }

  private _onStripSelect(
    ev: CustomEvent<{ position: number; id?: string }>,
    items: TimelineItem[],
  ) {
    if (!this._range) return;
    const item =
      (ev.detail.id && items.find((i) => i.id === ev.detail.id)) ||
      nearestItem(items, timeAt(ev.detail.position, this._viewRange()!));
    if (!item) return;
    const now = performance.now();
    const recent = now - this._lastStripScroll < 400;
    if (recent && item.id === this._lastStripItem) return;
    this._lastStripScroll = now;
    this._lastStripItem = item.id;
    void this._scrollTo(item.id, recent ? "auto" : "smooth");
  }

  private _toggleCategory(c: Category) {
    const categories = new Set(this._filter.categories);
    if (categories.has(c)) categories.delete(c);
    else categories.add(c);
    this._setFilter({ ...this._filter, categories });
  }

  private _setCamera(key: string) {
    this._setFilter({
      ...this._filter,
      cameras: key === "defaults" ? this._config?.defaultFilters.cameras : key ? [key] : [],
    });
  }

  private async _markReviewed(events: ReelEvent[]) {
    const hass = this._hass;
    const targets = events.filter(isUnreviewed);
    if (!hass || !targets.length) return;
    for (const e of targets) this._reviewed.add(e.id);
    // With "Unreviewed" picked the marked row leaves the list; close it, so it doesn't open
    // again (with its media) when the chip is switched off.
    const open = this._openId;
    if (this._filter.unreviewed && open) {
      if (targets.some((e) => e.id === open || !!e.aliases?.includes(open))) {
        this._openId = undefined;
      }
    }
    // The rows after the marked one, then those before it, nearest first: where focus goes
    // when the marked row leaves the list.
    const shown = [...this.renderRoot.querySelectorAll<HTMLElement>("button.row")].map(
      (r) => r.dataset.id ?? "",
    );
    const at = targets.length === 1 ? shown.indexOf(targets[0].id) : -1;
    const near = at < 0 ? [] : [...shown.slice(at + 1), ...shown.slice(0, at).reverse()];
    this._recompute();
    void this._keepFocusAfterMarking(targets.length === 1 ? targets[0].id : undefined, near);
    try {
      await markReviewed(
        hass,
        targets.map((e) => e.frigate!),
      );
    } catch (err) {
      console.warn("[event-reel] marking reviewed failed", err);
      for (const e of targets) this._reviewed.delete(e.id);
      this._recompute();
      this.dispatchEvent(
        new CustomEvent("hass-notification", {
          detail: { message: this._localize("action.mark_failed") },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  /** The pressed button disappears after marking; keep keyboard focus nearby. */
  private async _keepFocusAfterMarking(eventId?: string, near: string[] = []) {
    const active = this.renderRoot instanceof ShadowRoot ? this.renderRoot.activeElement : null;
    if (!active) return;
    await this.updateComplete;
    const row = (id: string) =>
      this.renderRoot.querySelector<HTMLElement>(`button.row[data-id="${CSS.escape(id)}"]`);
    // The marked row if it is still listed, else its nearest neighbour that is.
    const target =
      [eventId, ...near].reduce<HTMLElement | null>(
        (found, id) => found ?? (id ? row(id) : null),
        null,
      ) ??
      this.renderRoot.querySelector<HTMLElement>("button.row") ??
      // No row left ("Unreviewed" picked): the picked chip, or "Show all".
      this.renderRoot.querySelector<HTMLElement>('.fchip[aria-pressed="true"]') ??
      this.renderRoot.querySelector<HTMLElement>(".empty .linkish, .empty[tabindex]");
    target?.focus();
  }

  /** Whether `e` is the open row or the last one reached, also after a merge renamed it. */
  private _isReached(e: ReelEvent) {
    return [this._openId, this._reach].some(
      (id) => !!id && (e.id === id || !!e.aliases?.includes(id)),
    );
  }

  private _toggle(id: string) {
    // The user chose what to look at: a pending deep link no longer moves the view.
    this._linkedFollowed = true;
    this._archiveOpen = undefined;
    this._openId = this._openId === id ? undefined : id;
    if (this._openId) this._reach = id;
  }

  private _toggleGroup(id: string) {
    this._linkedFollowed = true;
    const next = new Set(this._openGroups);
    if (next.has(id)) {
      next.delete(id);
      // Closing a group closes the detail open inside it, which would otherwise open the
      // group again on the next refresh.
      const group = this._items.find((i) => i.id === id);
      const open = this._openId;
      if (open && group?.kind === "camera" && group.events.some((e) => e.id === open)) {
        this._openId = undefined;
      }
    } else next.add(id);
    this._openGroups = next;
  }

  private _moreInfo(entityId: string) {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
  }

  private _onKeyDown(ev: KeyboardEvent) {
    const rows = [...this.renderRoot.querySelectorAll<HTMLElement>("button.row")];
    const index = rows.indexOf(ev.target as HTMLElement);
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      if (index < 0) return;
      const next = rows[index + (ev.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        ev.preventDefault();
        next.focus();
      }
    } else if (ev.key === "Escape" && this._openId) {
      const id = this._openId;
      this._openId = undefined;
      this._linkedFollowed = true;
      void this.updateComplete.then(() =>
        this.renderRoot
          .querySelector<HTMLElement>(`button.row[data-id="${CSS.escape(id)}"]`)
          ?.focus(),
      );
    }
  }

  // ----- rendering -----

  private _cameraName(e: ReelEvent): string | undefined {
    if (e.camera) {
      return (
        this._config?.cameras[e.camera]?.name ??
        this._cameras?.get(e.camera)?.name ??
        this._hass?.states[e.camera]?.attributes.friendly_name ??
        e.camera
      );
    }
    return e.cameraLabel;
  }

  /** What the templates in `ui/` read for one render, and the actions their controls call. */
  private _view(): CardView {
    return {
      t: this._localize,
      archive: this._archiveControls(),
      config: this._config!,
      resolver: this._resolver,
      timeOpts: this._timeOpts(),
      relativeTime: this._config?.layout.show_relative_time
        ? new Intl.RelativeTimeFormat(this._language, { style: "short", numeric: "auto" })
        : undefined,
      tz: this._tz(),
      now: clock.now,
      day: this._day,
      loaded: this._loaded,
      caps: this._caps,
      errors: this._errors,
      lastEarlier: this._lastEarlier,
      bands: this._bands,
      presence: this._presence,
      filter: this._filter,
      cameraNames: this._cameraNames,
      openId: this._openId,
      openGroups: this._openGroups,
      highlight: this._highlight,
      stripCursor: this._stripCursor,
      linkedEvent: this._linkedEvent,
      viewRange: () => this._viewRange(),
      cameraName: (e) => this._cameraName(e),
      isReached: (e) => this._isReached(e),
      toggle: (id) => this._toggle(id),
      toggleGroup: (id) => this._toggleGroup(id),
      toggleCategory: (c) => this._toggleCategory(c),
      toggleBand: (key) => this._toggleBand(key),
      toggleUnreviewed: () => this._toggleUnreviewed(),
      toggleNobodyHome: () => this._toggleNobodyHome(),
      setCamera: (key) => this._setCamera(key),
      markReviewed: (events) => void this._markReviewed(events),
      moreInfo: (entityId) => this._moreInfo(entityId),
      stripSelect: (ev, items) => this._onStripSelect(ev, items),
      navTo: (day) => void this._navTo(day),
      previousDay: () => this._previousDay(),
      nextDay: () => this._nextDay(),
    };
  }

  /**
   * The range on screen: the live range runs on to now between refreshes, so a band or row
   * that began after the last refresh still has a place on the strip.
   */
  private _viewRange(): TimeRange | undefined {
    const range = this._range;
    if (!range || this._day) return range;
    return { start: range.start, end: Math.max(range.end, clock.now()) };
  }

  /** The context bands over the view; the live range's bands run on to now (§5.6). */
  private _computeBands(): ContextBand[] {
    const cfg = this._config;
    if (!cfg?.context.length || !this._range) return [];
    const now = clock.now();
    const range = this._viewRange()!;
    return contextBands(
      cfg.context,
      this._context,
      range,
      now,
      (id) => this._hass?.states[id]?.attributes.friendly_name ?? id,
    );
  }

  /** Who was home over the view, for the rows (§5.10); undefined when presence is off. */
  private _computePresence(): Presence | undefined {
    const cfg = this._config;
    if (!cfg?.presence || !this._range) return undefined;
    const states = this._hass?.states ?? {};
    const names = new Map(cfg.presence.people.map((p) => [p.entity, p.name]));
    // Every person of the last fetch for `presence: true`, else the configured order.
    const ids = cfg.presence.people.length
      ? [...names.keys()]
      : this._historyIds.filter((id) => id.startsWith("person.")).sort();
    const people = ids.map((id) => ({
      entity: id,
      // Without a friendly name, the object id: every full id would start with "person.".
      name: names.get(id) ?? states[id]?.attributes.friendly_name ?? id.split(".")[1],
      // Someone listed by hand counts even while their state is unknown (§5.10). An id that
      // doesn't exist (a typo, a removed person) doesn't count at all: it would switch the
      // flag off, for good or until its first recorded state.
      listed: names.has(id),
      exists: id in states,
    }));
    return computePresence(people, this._context, this._viewRange()!, clock.now());
  }

  private _toggleUnreviewed() {
    this._setFilter({ ...this._filter, unreviewed: !this._filter.unreviewed || undefined });
  }

  private _toggleNobodyHome() {
    this._setFilter({ ...this._filter, nobodyHome: !this._filter.nobodyHome || undefined });
  }

  private _toggleBand(key: string) {
    const bands = new Set(this._filter.bands);
    if (bands.has(key)) bands.delete(key);
    else bands.add(key);
    this._setFilter({ ...this._filter, bands });
  }

  /** The rows the list shows for a filter: filtered, then capped (§5.1). */
  private _visible(filter = this._filter, items = this._items) {
    // A picked band the config no longer has is ignored, so it can't hide every row.
    const picked = this._bands.filter((b) => filter.bands?.has(b.key));
    const presence = this._presence;
    // The per-event chips, all of which a row's event must pass (§5.1). "Nobody home" is
    // ignored while presence is off, like a band the config no longer has.
    const hit = allOf(
      picked.length ? inAnyBand(picked) : undefined,
      filter.unreviewed ? isUnreviewed : undefined,
      filter.nobodyHome && presence ? (e) => whileNobodyHome(presence, e) : undefined,
    );
    return visibleRows(
      items,
      filter,
      this._config!.maxEvents,
      (item) => allItemEvents(item).some((e) => this._isReached(e)),
      hit,
    );
  }

  /**
   * Sets the filter from a chip or the camera menu. An open row the new filter hides is
   * closed, so it doesn't open again (with its media) when the filter is switched off.
   */
  private _setFilter(next: FilterState) {
    this._linkedFollowed = true;
    this._filter = next;
    const open = this._openId;
    if (!open) return;
    const listed = this._visible(next).list.some((item) =>
      allItemEvents(item).some((e) => e.id === open || !!e.aliases?.includes(open)),
    );
    if (!listed) this._openId = undefined;
  }

  protected override render() {
    if (!this._config) return nothing;
    const t = this._localize;
    this._bands = this._computeBands();
    this._presence = this._computePresence();
    const view = this._view();
    const shown = this._visible();
    const filtered = shown.list;
    // A quiet day still shows its bands: the strip, their chips (at 0) and the legend.
    // A picked chip keeps the bar up on an empty day too, so it can be switched off there.
    const f = this._filter;
    const picks =
      f.categories.size > 0 ||
      !!f.cameras?.length ||
      !!f.bands?.size ||
      !!f.unreviewed ||
      !!f.nobodyHome;
    const showBar =
      this._loaded &&
      (this._items.length > 0 || this._bands.some((b) => b.intervals.length) || picks);
    return html`
      <ha-card .header=${this._config.title || undefined}>
        ${renderDayNav(view)} ${renderArchive(view)} ${renderWarnings(view)}
        ${
          this._notice
            ? html`<div class="notice" role="status">
                <span>${this._notice}</span>
                <button
                  class="linkish"
                  aria-label=${t("detail.close")}
                  @click=${() => (this._notice = undefined)}
                >
                  ✕
                </button>
              </div>`
            : nothing
        }
        ${
          showBar
            ? html`<div class="sticky">
                ${renderToolbar(view, this._items, filtered)} ${renderStrip(view, filtered)}
                ${renderLegend(view)}
              </div>`
            : nothing
        }
        ${
          !this._loaded || (this._partial && !this._items.length)
            ? html`<div class="empty" role="status">${t("loading")}</div>`
            : filtered.length
              ? html`<div
                    class="list ${this._config.density} ${this._config.layout.thumbnail_size} ${this._config.layout.max_height ? "bounded" : ""}"
                    style="--reel-lines:${this._config.layout.description_lines};--reel-height:${this._config.layout.max_height}px"
                    role="list"
                    @keydown=${(ev: KeyboardEvent) => this._onKeyDown(ev)}
                  >
                    ${renderList(view, filtered)}
                  </div>
                  ${shown.hidden ? cappedNote(view, shown.hidden) : nothing}`
              : this._items.length
                ? !this._config.filters
                  ? html`<div class="empty" role="status" tabindex="-1">
                      ${t("filter.no_matches")}
                    </div>`
                  : html`<div class="empty">
                      <button
                        class="linkish"
                        @click=${() => (this._filter = { categories: new Set() })}
                      >
                        ${t("filter.clear")}
                      </button>
                    </div>`
                : renderEmpty(view)
        }
      </ha-card>
    `;
  }

  /**
   * Marks the sides of the chip bar that have more chips out of view (`more-left`,
   * `more-right`), for the edge fade that shows the bar scrolls. Its chips change on render,
   * its scroll position on scroll, and its width or a chip's width (an icon that loads late)
   * on resize.
   */
  private _watchChipbar() {
    const el = this.renderRoot.querySelector<HTMLElement>(".chipbar") ?? undefined;
    if (this._chipbar?.el !== el) {
      this._unwatchChipbar();
      if (!el) return;
      const update = () => {
        const rtl = getComputedStyle(el).direction === "rtl";
        const edges = scrollEdges(el.scrollLeft, el.clientWidth, el.scrollWidth, rtl);
        el.classList.toggle("more-left", edges.left);
        el.classList.toggle("more-right", edges.right);
      };
      const observer = new ResizeObserver(update);
      el.addEventListener("scroll", update, { passive: true });
      this._chipbar = { el, observer, onScroll: update };
    }
    // The chips may have changed: observe the bar and each chip again.
    const watch = this._chipbar;
    if (!watch) return;
    watch.observer.disconnect();
    watch.observer.observe(watch.el);
    for (const chip of watch.el.children) watch.observer.observe(chip);
    watch.onScroll();
  }

  private _unwatchChipbar() {
    if (!this._chipbar) return;
    this._chipbar.observer.disconnect();
    this._chipbar.el.removeEventListener("scroll", this._chipbar.onScroll);
    this._chipbar = undefined;
  }

  protected override updated() {
    this._watchChipbar();
    const sticky = this.renderRoot.querySelector<HTMLElement>(".sticky");
    if (!sticky) {
      this.style.removeProperty("--reel-sticky-height");
      return;
    }
    this._stickyObserver ??= new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? 0;
      this.style.setProperty("--reel-sticky-height", `${Math.ceil(h)}px`);
    });
    this._stickyObserver.disconnect();
    this._stickyObserver.observe(sticky);
  }

  static override styles = styles;
}

if (!customElements.get("event-reel-card")) {
  customElements.define("event-reel-card", EventReelCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "event-reel-card",
    name: "Event Reel Card",
    description: "A compact timeline of the day's events with animated camera previews.",
    preview: true,
  });
  console.info(`%c EVENT-REEL-CARD %c v${__VERSION__} `, "background:#03a9f4;color:#fff", "");
}
