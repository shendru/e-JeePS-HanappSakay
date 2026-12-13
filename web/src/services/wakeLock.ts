/**
 * Screen Wake Lock API helper for Driver mode.
 * Keeps the browser screen awake while driving until native background GPS is added in Phase 5.
 */

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
}

export class ScreenWakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;
  private active = false;

  private handleVisibilityChange = () => {
    if (this.active && document.visibilityState === "visible") {
      void this.acquire();
    }
  };

  async enable(): Promise<boolean> {
    this.active = true;
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    return this.acquire();
  }

  private async acquire(): Promise<boolean> {
    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock) {
      return false;
    }
    try {
      this.sentinel = await nav.wakeLock.request("screen");
      return true;
    } catch {
      return false;
    }
  }

  async disable(): Promise<void> {
    this.active = false;
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    if (this.sentinel && !this.sentinel.released) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      }
    }
    this.sentinel = null;
  }
}
