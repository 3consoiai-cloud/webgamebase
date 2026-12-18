/*
 * Cross-origin & same-origin bridge SDK for GameHub games.
 *
 * Screen and controller pages run inside the host shell iframe (same-origin
 * or hosted externally on another domain/port). This client keeps game code
 * independent from the host implementation and relays compact messages
 * securely via postMessage to the resolved GameHub host origin.
 */
(function (global) {
  "use strict";

  function parseHttpOrigin(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {}
    return null;
  }

  function resolveHubOrigin(options) {
    const optOrigin = parseHttpOrigin(options && options.hubOrigin);
    if (optOrigin) return optOrigin;

    try {
      const search = global.location && global.location.search ? global.location.search : "";
      if (search) {
        const params = new URLSearchParams(search);
        const queryOrigin = parseHttpOrigin(params.get("hubOrigin"));
        if (queryOrigin) return queryOrigin;
      }
    } catch {}

    try {
      const refOrigin = parseHttpOrigin(global.document && global.document.referrer);
      if (refOrigin) return refOrigin;
    } catch {}

    try {
      const selfOrigin = parseHttpOrigin(global.location && global.location.origin);
      if (selfOrigin) return selfOrigin;
    } catch {}

    return "*";
  }

  class GameClient {
    constructor(options = {}) {
      this.role = options.role || "screen";
      this.hubOrigin = resolveHubOrigin(options);
      this.listeners = new Map();
      this.deviceId = null;
      this.devices = [];
      this.readyState = false;
      this._destroyed = false;
      this._readyRetryTimer = null;
      this._readyRetryDelay = 1000;
      this._lastReadyPayload = null;
      this._onMessage = (event) => {
        if (event.source !== global.parent) return;
        if (this.hubOrigin !== "*" && event.origin !== this.hubOrigin) return;
        if (!event.data || typeof event.data !== "object") return;
        const data = event.data;
        if (data.action === "ready") {
          this.readyState = true;
          this._clearReadyRetry();
          this.deviceId = data.device_id ?? null;
          this.devices = Array.isArray(data.devices) ? data.devices : [];
        } else if (data.action === "update") {
          if (data.device_id !== undefined) this.devices[data.device_id] = data.device_data || null;
        }
        this._emit(data.action, data);
      };
      global.addEventListener("message", this._onMessage);
    }

    _clearReadyRetry() {
      if (this._readyRetryTimer !== null) {
        clearTimeout(this._readyRetryTimer);
        this._readyRetryTimer = null;
      }
    }

    _scheduleReadyRetry() {
      this._clearReadyRetry();
      if (this._destroyed || this.readyState || !this._lastReadyPayload) return;
      const delay = this._readyRetryDelay;
      this._readyRetryTimer = setTimeout(() => {
        this._readyRetryTimer = null;
        if (this._destroyed || this.readyState || !this._lastReadyPayload) return;
        const sent = this._post(this._lastReadyPayload);
        if (sent) {
          this._readyRetryDelay = Math.min(5000, Math.round(this._readyRetryDelay * 1.5));
          this._scheduleReadyRetry();
        }
      }, delay);
    }

    _emit(type, payload) {
      const list = this.listeners.get(type) || [];
      for (const handler of list) {
        try { handler(payload); } catch (error) { setTimeout(() => { throw error; }, 0); }
      }
    }

    on(type, handler) {
      if (typeof handler !== "function") return () => {};
      const list = this.listeners.get(type) || [];
      list.push(handler);
      this.listeners.set(type, list);
      return () => this.off(type, handler);
    }

    off(type, handler) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((item) => item !== handler));
    }

    ready(options = {}) {
      const payload = {
        action: "ready",
        version: options.version || "1.0",
        synchronize_time: options.synchronizeTime !== false && options.synchronize_time !== false,
        location: options.location || this.role,
      };

      if (options.translation !== undefined) {
        payload.translation = options.translation;
      }

      const deviceMotion =
        options.device_motion !== undefined ? options.device_motion : options.deviceMotion;
      if (deviceMotion !== undefined) {
        payload.device_motion = deviceMotion;
      }

      const silencePlayers =
        options.silencePlayers !== undefined ? options.silencePlayers : options.silence_players;
      if (silencePlayers !== undefined) {
        payload.silencePlayers = silencePlayers;
      }

      const supportsNativeGameSizing =
        options.supportsNativeGameSizing !== undefined
          ? options.supportsNativeGameSizing
          : options.supports_native_game_sizing;
      if (supportsNativeGameSizing !== undefined) {
        payload.supportsNativeGameSizing = supportsNativeGameSizing;
      }

      this._lastReadyPayload = payload;
      const sent = this._post(payload);
      if (sent && !this.readyState && !this._destroyed) {
        this._readyRetryDelay = 1000;
        this._scheduleReadyRetry();
      }
      return sent;
    }

    send(to, data) {
      return this._post({ action: "message", to, data });
    }

    broadcast(data) {
      return this._post({ action: "message", data });
    }

    restart() {
      return this._post({ action: "restart" });
    }

    set(key, value) {
      return this._post({ action: "set", key, value });
    }

    event(type, data) {
      return this._post({ action: "event", type, data });
    }

    vibrate(duration = 25) {
      if (navigator.vibrate) navigator.vibrate(Number(duration) || 25);
      return this.set("vibrate", duration);
    }

    destroy() {
      this._destroyed = true;
      this._clearReadyRetry();
      this._lastReadyPayload = null;
      global.removeEventListener("message", this._onMessage);
      this.listeners.clear();
    }

    _post(payload) {
      if (!global.parent || global.parent === global) return false;
      global.parent.postMessage(payload, this.hubOrigin);
      return true;
    }
  }

  global.GameClient = GameClient;
})(window);
