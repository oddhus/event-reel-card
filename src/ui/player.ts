// Inline player for the exact clip: Frigate VOD over HLS (hls.js or native), Nest clips as
// MP4. Falls back to the low-res preview, then a still, when the device can't decode the
// recording or it is missing (§5.4).

import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import type HlsType from "hls.js/light";
import { frigateMedia } from "../core/media";
import type { MediaResolver } from "../core/media";
import { countsAsStall, missingStatus, offersDownload, stallVerdict } from "../core/playback";
import type { PlayerStatus } from "../core/playback";
import type { Localize, MediaRef, ReelEvent } from "../types";
import { motionAllowed } from "./preview";

type Status = PlayerStatus;
type FallbackStatus = Exclude<Status, "loading" | "playing">;

/** Cameras whose recordings failed to decode in this session: open them straight in fallback. */
const codecBlocked = new Set<string>();
/** Cameras that stalled once after their metadata loaded: a second stall blocks the codec. */
const stalledOnce = new Set<string>();

const WATCHDOG_MS = 4000;
const WIDEN_STEP = 30;
const TICK = 2000;

let hlsModule: Promise<typeof HlsType> | undefined;
/** Seconds buffered from the current position on. */
function bufferedAhead(video: HTMLVideoElement): number {
  const { buffered, currentTime } = video;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= currentTime + 0.5 && buffered.end(i) > currentTime) {
      return buffered.end(i) - currentTime;
    }
  }
  return 0;
}

const loadHls = () => (hlsModule ??= import("hls.js/light").then((m) => m.default));

/** What identifies "the same clip": a new object for the same event must not restart playback. */
const clipKey = (e: ReelEvent | undefined) =>
  e ? `${e.id}|${e.clip?.path ?? ""}|${e.frigate?.instance ?? ""}/${e.frigate?.camera ?? ""}` : "";

export class EventReelPlayer extends LitElement {
  static override properties = {
    event: { attribute: false },
    padding: { attribute: false },
    clipMode: {},
    _status: { state: true },
    _fallbackUrl: { state: true },
    _fallbackFailed: { state: true },
    _downloadUrl: { state: true },
    _pendingUrl: { state: true },
    _extra: { state: true },
  };

  declare resolver?: MediaResolver;
  declare localize?: Localize;
  declare now?: () => number;
  declare event?: ReelEvent;
  declare padding: [number, number];
  declare clipMode: "auto" | "preview";
  declare _status: Status;
  declare _fallbackUrl?: string;
  declare _fallbackFailed: boolean;
  /** The preview the last fallback tried, so a new one can replace a still. */
  private fallbackPath?: string;
  declare _downloadUrl?: string;
  /** The animated preview, looped over the player until the clip actually plays. */
  declare _pendingUrl?: string;
  declare _extra: [number, number];

  private hls?: HlsType;
  /** Removes the video listeners of the current load (the element is reused for ±30 s). */
  private listeners?: AbortController;
  private watchdog?: number;
  private startTimer?: number;
  private loadToken = 0;
  private currentKey = "";
  private needsStart = false;
  private authRetried = false;

  constructor() {
    super();
    this.padding = [10, 20];
    this.clipMode = "auto";
    this._status = "loading";
    this._fallbackFailed = false;
    this._extra = [0, 0];
  }

  override connectedCallback() {
    super.connectedCallback();
    // Re-attached (e.g. moved in the list): start again, the old session was torn down.
    if (this.hasUpdated && this.event) this.needsStart = true;
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.loadToken++;
    this.teardown();
  }

  protected override willUpdate(changed: PropertyValues) {
    if (changed.has("event")) {
      const key = clipKey(this.event);
      if (key !== this.currentKey) {
        this.currentKey = key;
        this._extra = [0, 0];
        this.needsStart = true;
      } else if (
        this._fallbackFailed &&
        this.event?.preview?.[0] &&
        this.event.preview[0].path !== this.fallbackPath &&
        this._status !== "loading" &&
        this._status !== "playing"
      ) {
        // A preview arrived after the fallback found none (a moment's preview waits until
        // its span has passed, §3.5): show it in place of the still once it resolves.
        void this.fallback(this.loadToken, this._status);
      }
    }
    if (changed.has("_extra") && changed.get("_extra") !== undefined) this.needsStart = true;
    if (changed.has("clipMode") && changed.get("clipMode") !== undefined) this.needsStart = true;
  }

  protected override updated() {
    if (this.needsStart && this.isConnected) {
      this.needsStart = false;
      this.authRetried = false;
      void this.start();
    }
  }

  private get t(): Localize {
    return this.localize ?? ((k) => k);
  }

  private alive(token: number) {
    return token === this.loadToken && this.isConnected;
  }

  private range(): [number, number] {
    const e = this.event!;
    const nowEnd = (this.now?.() ?? Date.now() / 1000) - 5;
    // A review without an end is still running. A moment without a review (§3.5) is an
    // instant: its clip is the padding around it.
    const end = e.end ?? (e.frigate?.reviewId ? nowEnd : Math.min(e.start, nowEnd));
    return [e.start - this.padding[0] - this._extra[0], end + this.padding[1] + this._extra[1]];
  }

  private stopWatchdog() {
    this.listeners?.abort();
    this.listeners = undefined;
    window.clearTimeout(this.watchdog);
    window.clearInterval(this.startTimer);
    this.watchdog = undefined;
    this.startTimer = undefined;
  }

  private teardown() {
    this.stopWatchdog();
    this.hls?.destroy();
    this.hls = undefined;
    const video = this.video;
    if (video) {
      video.removeAttribute("src");
      video.load();
    }
  }

  private get video(): HTMLVideoElement | null {
    return this.renderRoot.querySelector("video.main");
  }

  private async start() {
    const e = this.event;
    if (!e || !this.resolver) return;
    const token = ++this.loadToken;
    this.teardown();
    this._status = "loading";
    this._fallbackUrl = undefined;
    this._fallbackFailed = false;
    void this.prepareDownload(e, token);
    void this.preparePending(e, token);

    if (e.clip) {
      await this.playFile(e.clip, token);
      return;
    }
    if (!e.frigate) {
      await this.fallback(token, "unavailable");
      return;
    }
    if (this.clipMode === "preview" || (e.camera && codecBlocked.has(e.camera))) {
      await this.fallback(token, "codec");
      return;
    }

    const [start, end] = this.range();
    const ref = frigateMedia.vod(e.frigate, start, end);
    let url: string;
    try {
      url = await this.resolver.url(ref);
    } catch {
      await this.fallback(token, "unavailable");
      return;
    }
    if (!this.alive(token)) return;
    await this.updateComplete;
    const video = this.video;
    if (!video || !this.alive(token)) return;

    const Hls = await loadHls();
    if (!this.alive(token)) return;
    const native = !Hls.isSupported();
    if (!native) {
      const hls = new Hls({ maxBufferLength: 30, backBufferLength: 30 });
      this.hls = hls;
      const touch = () => this.touch();
      hls.on(Hls.Events.MANIFEST_LOADED, touch);
      hls.on(Hls.Events.LEVEL_LOADED, touch);
      hls.on(Hls.Events.FRAG_LOADING, touch);
      hls.on(Hls.Events.FRAG_LOADED, touch);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal || !this.alive(token)) return;
        const code = (data.response as { code?: number } | undefined)?.code;
        if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR && code === 404) {
          void this.fallback(
            token,
            missingStatus(!!e.frigate?.reviewId, end, this.now?.() ?? Date.now() / 1000),
          );
        } else if ((code === 401 || code === 403) && !this.authRetried) {
          // The signature expired mid-clip: sign again once.
          this.authRetried = true;
          this.resolver?.invalidate(ref);
          void this.start();
        } else if (
          data.type === Hls.ErrorTypes.MEDIA_ERROR ||
          /codec/i.test(String(data.details))
        ) {
          this.blockCodec();
          void this.fallback(token, "codec");
        } else {
          void this.fallback(token, "unavailable");
        }
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
    } else {
      this.blockCodec();
      await this.fallback(token, "codec");
      return;
    }
    this.armWatchdog(video, token, native, false);
    this.play(video, token);
  }

  private blockCodec() {
    if (this.event?.camera) codecBlocked.add(this.event.camera);
  }

  private lastActivity = 0;
  private startedAt = 0;

  private play(video: HTMLVideoElement, token: number) {
    video.play().catch((err: unknown) => {
      // Autoplay refused (Low Power Mode, say): the clip is fine, it only needs a tap.
      if ((err as { name?: string } | undefined)?.name === "NotAllowedError") this.handOver(token);
    });
  }

  /** Stops waiting for playback to start and leaves the video and its controls to the user. */
  private handOver(token: number) {
    if (!this.alive(token) || this._status !== "loading") return;
    window.clearInterval(this.startTimer);
    this._status = "playing";
  }

  private touch() {
    this.lastActivity = performance.now() / 1000;
  }

  /**
   * Falls back when playback never starts (stalled, or a codec the device silently can't
   * play), on decode errors, and in the "audio but black video" case. A clip (a Nest MP4)
   * is H.264 that every browser plays, so its failures are never the codec: a missing clip
   * answers 404, which the video element reports as an unsupported format.
   */
  private armWatchdog(video: HTMLVideoElement, token: number, native: boolean, clip: boolean) {
    const fail = (status: FallbackStatus) => {
      if (clip && status === "codec") status = "unavailable";
      if (status === "codec") this.blockCodec();
      void this.fallback(token, status);
    };
    this.startedAt = performance.now() / 1000;
    this.touch();
    this.listeners?.abort();
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    const activity = () => this.touch();
    for (const type of ["progress", "loadedmetadata", "loadeddata", "canplay"]) {
      video.addEventListener(type, activity, { signal });
    }
    // Paused through the controls before the first frame: the user is in charge now.
    video.addEventListener("pause", () => this.handOver(token), { signal });

    const camera = this.event?.camera;
    this.startTimer = window.setInterval(() => {
      if (!this.alive(token) || this._status !== "loading") {
        window.clearInterval(this.startTimer);
        return;
      }
      const now = performance.now() / 1000;
      if (document.visibilityState === "hidden") {
        // Browsers hold back playback in hidden pages; don't count that time.
        this.startedAt += TICK / 1000;
        this.lastActivity = now;
        return;
      }
      const verdict = stallVerdict({
        native,
        idle: now - this.lastActivity,
        elapsed: now - this.startedAt,
        readyState: video.readyState,
        bufferedAhead: bufferedAhead(video),
        stalledBefore: !!camera && stalledOnce.has(camera),
      });
      if (verdict === "wait") return;
      if (verdict === "unavailable" && !clip && camera && countsAsStall(native, video.readyState))
        stalledOnce.add(camera);
      fail(verdict);
    }, TICK);

    video.addEventListener(
      "error",
      () => {
        if (!this.alive(token)) return;
        const code = video.error?.code;
        const codec =
          code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE;
        fail(codec ? "codec" : "unavailable");
      },
      { once: true, signal },
    );

    video.addEventListener(
      "playing",
      () => {
        if (!this.alive(token)) return;
        this._status = "playing";
        if (camera) stalledOnce.delete(camera);
        window.clearInterval(this.startTimer);
        window.clearTimeout(this.watchdog);
        this.watchdog = window.setTimeout(() => {
          if (!this.alive(token)) return;
          const frames =
            video.getVideoPlaybackQuality?.().totalVideoFrames ??
            (video as HTMLVideoElement & { webkitDecodedFrameCount?: number })
              .webkitDecodedFrameCount;
          if (frames === 0 && video.currentTime > 1) fail("codec");
        }, WATCHDOG_MS);
      },
      { once: true, signal },
    );
  }

  private async playFile(ref: MediaRef, token: number) {
    try {
      const url = await this.resolver!.url(ref);
      if (!this.alive(token)) return;
      await this.updateComplete;
      const video = this.video;
      if (!video || !this.alive(token)) return;
      video.src = url;
      this.armWatchdog(video, token, true, true);
      this.play(video, token);
    } catch {
      await this.fallback(token, "unavailable");
    }
  }

  private async fallback(token: number, status: FallbackStatus) {
    if (!this.alive(token)) return;
    this.stopWatchdog();
    this.hls?.destroy();
    this.hls = undefined;
    this._status = status;
    const ref = this.event?.preview?.[0];
    this.fallbackPath = ref?.path;
    // The still (and a message that promises no preview) shows until the preview resolves.
    this._fallbackFailed = true;
    if (!ref || !this.resolver) return;
    try {
      const url = await this.resolver.url(ref);
      if (this.alive(token)) {
        this._fallbackUrl = url;
        this._fallbackFailed = false;
      }
    } catch {
      if (this.alive(token)) this._fallbackFailed = true;
    }
  }

  private onFallbackError() {
    this._fallbackUrl = undefined;
    this._fallbackFailed = true;
  }

  private async preparePending(e: ReelEvent, token: number) {
    this._pendingUrl = undefined;
    const ref = e.preview?.[0];
    // With reduced motion or data saving, the still stands in while the clip loads.
    if (!ref || !this.resolver || !motionAllowed()) return;
    try {
      const url = await this.resolver.url(ref);
      if (this.alive(token)) this._pendingUrl = url;
    } catch {
      /* the loading label is enough */
    }
  }

  private async prepareDownload(e: ReelEvent, token: number) {
    this._downloadUrl = undefined;
    if (!this.resolver) return;
    const ref =
      e.clip ?? (e.frigate ? frigateMedia.recording(e.frigate, ...this.range()) : undefined);
    if (!ref) return;
    try {
      const url = await this.resolver.url(ref);
      if (this.alive(token)) this._downloadUrl = url;
    } catch {
      /* no download button */
    }
  }

  private retry() {
    this.authRetried = false;
    void this.start();
    // The button goes away while the clip loads: keep keyboard focus in the player.
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".stage")?.focus(),
    );
  }

  private widen(which: 0 | 1) {
    const next: [number, number] = [...this._extra];
    next[which] += WIDEN_STEP;
    this._extra = next;
  }

  private message(): string | undefined {
    switch (this._status) {
      case "codec":
        // Without a preview to show, don't promise one.
        return this.t(this._fallbackFailed ? "player.codec_still" : "player.codec");
      case "deleted":
        return this.t("player.deleted");
      case "no_recording":
        return this.t("player.no_recording");
      case "unavailable":
        return this.t("player.unavailable");
      default:
        return undefined;
    }
  }

  private renderFallback() {
    if (this._fallbackUrl && !this._fallbackFailed) {
      return html`<video
        class="fallback"
        src=${this._fallbackUrl}
        muted
        loop
        autoplay
        playsinline
        controls
        @error=${this.onFallbackError}
      ></video>`;
    }
    if (this._fallbackFailed && this.event?.thumbnail?.length) {
      return html`<event-reel-preview
        class="still"
        .resolver=${this.resolver}
        .thumbnail=${this.event.thumbnail}
        mode="still"
      ></event-reel-preview>`;
    }
    return html`<div class="empty"></div>`;
  }

  protected override render() {
    if (!this.event) return nothing;
    const fallback =
      this._status === "codec" ||
      this._status === "deleted" ||
      this._status === "no_recording" ||
      this._status === "unavailable";
    const canWiden = !!this.event.frigate && !fallback;
    const msg = this.message();
    return html`
      <div class="stage" tabindex="-1" role="group" aria-label=${this.event.title}>
        ${
          fallback
            ? this.renderFallback()
            : html`<video class="main" muted playsinline controls preload="auto"></video>`
        }
        ${
          // While loading: the still, with the looping preview on top once it is ready (it
          // stays transparent until its first frame, so the still shows through meanwhile).
          this._status === "loading" && this.event.thumbnail?.length
            ? html`<event-reel-preview
                class="still pending"
                .resolver=${this.resolver}
                .thumbnail=${this.event.thumbnail}
                mode="still"
                aria-hidden="true"
              ></event-reel-preview>`
            : nothing
        }
        ${
          this._status === "loading" && this._pendingUrl
            ? html`<video
                class="pending"
                src=${this._pendingUrl}
                muted
                loop
                autoplay
                playsinline
                aria-hidden="true"
              ></video>`
            : nothing
        }
        ${
          this._status === "loading"
            ? html`<div class="loading" role="status">${this.t("player.loading")}</div>`
            : nothing
        }
      </div>
      ${msg ? html`<p class="msg" role="status">${msg}</p>` : nothing}
      <div class="controls">
        ${
          canWiden
            ? html`<button
                  aria-label=${this.t("detail.earlier_label")}
                  @click=${() => this.widen(0)}
                >
                  ${this.t("detail.earlier")}
                </button>
                <button aria-label=${this.t("detail.later_label")} @click=${() => this.widen(1)}>
                  ${this.t("detail.later")}
                </button>`
            : nothing
        }
        ${
          this._status === "unavailable" && (this.event.clip || this.event.frigate)
            ? html`<button @click=${this.retry}>${this.t("player.retry")}</button>`
            : nothing
        }
        <span class="spacer"></span>
        ${
          this._downloadUrl && offersDownload(this._status)
            ? html`<a
                class="button"
                href=${this._downloadUrl}
                download
                target="_blank"
                rel="noopener"
                >${this.t("detail.download")}</a
              >`
            : nothing
        }
      </div>
    `;
  }

  static override styles = css`
    :host {
      display: block;
    }
    .stage {
      position: relative;
      aspect-ratio: 16 / 9;
      background: #000;
      border-radius: 8px;
      overflow: hidden;
    }
    video,
    .empty,
    .still {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .stage:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .pending {
      pointer-events: none;
    }
    .loading {
      position: absolute;
      inset: auto 0 0 0;
      padding: 6px 10px;
      font-size: 0.85em;
      color: #fff;
      background: linear-gradient(transparent, rgba(0, 0, 0, 0.6));
      pointer-events: none;
    }
    .msg {
      margin: 8px 0 0;
      font-size: 0.85em;
      color: var(--secondary-text-color);
    }
    .controls {
      display: flex;
      gap: 8px;
      align-items: center;
      margin-top: 8px;
    }
    .spacer {
      flex: 1;
    }
    button,
    .button {
      font: inherit;
      font-size: 0.85em;
      padding: 4px 10px;
      border-radius: 16px;
      border: 1px solid var(--divider-color);
      background: none;
      color: var(--primary-text-color);
      cursor: pointer;
      text-decoration: none;
    }
    button:focus-visible,
    .button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
  `;
}

if (!customElements.get("event-reel-player")) {
  customElements.define("event-reel-player", EventReelPlayer);
}
