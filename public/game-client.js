/*
 * Small same-origin bridge for uploaded games.
 *
 * Screen and controller pages run inside the host shell. This client keeps
 * game code independent from the host implementation and sends only compact
 * messages through the host's local WebSocket room.
 */
(function (global) {
  "use strict";

  class GameClient {
    constructor(options = {}) {
      this.role = options.role || "screen";
      this.listeners = new Map();
      this.deviceId = null;
      this.devices = [];
      this.readyState = false;
      this._onMessage = (event) => {
        if (event.source !== global.parent || !event.data || typeof event.data !== "object") return;
        const data = event.data;
        if (data.action === "ready") {
          this.readyState = true;
          this.deviceId = data.device_id ?? null;
          this.devices = Array.isArray(data.devices) ? data.devices : [];
        } else if (data.action === "update") {
          this.deviceId = this.deviceId ?? data.device_id ?? null;
          if (data.device_id !== undefined) this.devices[data.device_id] = data.device_data || null;
        }
        this._emit(data.action, data);
      };
      global.addEventListener("message", this._onMessage);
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
      return this._post({
        action: "ready",
        version: options.version || "1.0",
        synchronize_time: options.synchronizeTime !== false,
        location: options.location || this.role,
      });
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
      global.removeEventListener("message", this._onMessage);
      this.listeners.clear();
    }

    _post(payload) {
      if (!global.parent || global.parent === global) return false;
      global.parent.postMessage(payload, global.location.origin);
      return true;
    }
  }

  global.GameClient = GameClient;
})(window);
