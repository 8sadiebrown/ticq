// Bridge to the Capacitor iOS shell. Every function is a no-op (or uses normal web behaviour) in regular browsers.

type PluginListener = { remove: () => Promise<void> | void };
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    Browser?: { open: (options: { url: string }) => Promise<void> };
    Share?: { share: (options: { title?: string; text?: string; url?: string; dialogTitle?: string }) => Promise<unknown> };
    Haptics?: {
      impact?: (options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void>;
      notification?: (options: { type: "SUCCESS" | "WARNING" | "ERROR" }) => Promise<void>;
      selectionChanged?: () => Promise<void>;
    };
    PushNotifications?: {
      checkPermissions: () => Promise<{ receive: string }>;
      requestPermissions: () => Promise<{ receive: string }>;
      register: () => Promise<void>;
      addListener: (event: string, cb: (data: { value?: string; notification?: { data?: Record<string, unknown> } }) => void) => Promise<PluginListener> | PluginListener;
    };
  };
};

function cap(): CapacitorGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True only inside the native iOS (or Android) app shell. */
export function isNativeApp(): boolean {
  try {
    return Boolean(cap()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function isNativeIos(): boolean {
  return isNativeApp() && cap()?.getPlatform?.() === "ios";
}

/** Opens an outside link in the system browser sheet when native; returns false on the web so the caller leaves it alone. */
export async function openExternal(url: string): Promise<boolean> {
  const browser = cap()?.Plugins?.Browser;
  if (!isNativeApp() || !browser) return false;
  try {
    await browser.open({ url });
    return true;
  } catch {
    return false;
  }
}

export type ShareResult = "shared" | "copied" | "cancelled" | "unavailable";

/** Native share sheet in the app, Web Share on browsers that have it, otherwise copies the link. */
export async function shareLink(data: { title?: string; text?: string; url: string }): Promise<ShareResult> {
  const nativeShare = cap()?.Plugins?.Share;
  if (isNativeApp() && nativeShare) {
    try {
      await nativeShare.share(data);
      return "shared";
    } catch {
      return "cancelled";
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(data);
      return "shared";
    } catch {
      return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(data.url);
    return "copied";
  } catch {
    return "unavailable";
  }
}

export function hapticTap(): void {
  if (!isNativeApp()) return;
  cap()?.Plugins?.Haptics?.impact?.({ style: "LIGHT" }).catch(() => undefined);
}

export function hapticSuccess(): void {
  if (!isNativeApp()) return;
  cap()?.Plugins?.Haptics?.notification?.({ type: "SUCCESS" }).catch(() => undefined);
}

export function hapticSelection(): void {
  if (!isNativeApp()) return;
  cap()?.Plugins?.Haptics?.selectionChanged?.().catch(() => undefined);
}

let pendingToken: string | null = null;
let retryArmed = false;

async function sendPushToken(value: string): Promise<void> {
  try {
    const res = await fetch("/api/push/ios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: value }),
      credentials: "same-origin",
    });
    if (res.status === 401) {
      // Not signed in yet (for example on the login page). Try again after the reader taps something.
      pendingToken = value;
      if (!retryArmed) {
        retryArmed = true;
        document.addEventListener("click", () => {
          if (!pendingToken) return;
          const retry = pendingToken;
          pendingToken = null;
          window.setTimeout(() => void sendPushToken(retry), 1500);
        }, true);
      }
    }
  } catch {
    // Offline or blocked; the next app launch registers again.
  }
}

/** Asks for notification permission in the iOS app and sends the APNs device token to the server. No-op on the web. */
export async function registerNativePush(): Promise<void> {
  const push = cap()?.Plugins?.PushNotifications;
  if (!isNativeIos() || !push) return;
  try {
    let status = await push.checkPermissions();
    if (status.receive === "prompt" || status.receive === "prompt-with-rationale") status = await push.requestPermissions();
    if (status.receive !== "granted") return;
    await push.addListener("registration", (token) => {
      if (!token.value) return;
      void sendPushToken(token.value);
    });
    await push.addListener("registrationError", () => undefined);
    await push.addListener("pushNotificationActionPerformed", (event) => {
      const url = event.notification?.data?.url;
      if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) window.location.assign(url);
    });
    await push.register();
  } catch {
    // Push is optional; never let it break the app.
  }
}
