/**
 * Push-ready notification abstraction (no fake sends).
 *
 * Today this only reports/asks permission in the shell that supports it:
 *  - Web/PWA: Notification API permission (a service worker is registered,
 *    so web push can be wired later with VAPID keys + a server sender).
 *  - Native: the Capacitor PushNotifications plugin is NOT bundled yet;
 *    when it is added (docs/APP.md), registerPush() is the one place that
 *    starts returning a device token for the server to store.
 * Nothing here sends a notification.
 */
export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

export function notificationPermission(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Returns a push registration token when a real push plugin exists in the
 * native shell; otherwise null with the reason. Callers must not treat
 * null as subscribed.
 */
export async function registerPush(): Promise<{ token: string | null; reason?: string }> {
  const cap = (globalThis as any)?.Capacitor;
  const plugin = cap?.Plugins?.PushNotifications;
  if (!cap?.isNativePlatform?.() || !plugin?.register) {
    return {
      token: null,
      reason: "Push is not wired in this build yet (see docs/APP.md). No notifications will be sent.",
    };
  }
  const perm = await plugin.requestPermissions?.();
  if (perm && perm.receive !== "granted") {
    return { token: null, reason: "Notification permission was not granted." };
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: { token: string | null; reason?: string }) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    plugin.addListener?.("registration", (t: any) => done({ token: t?.value ?? null }));
    plugin.addListener?.("registrationError", (e: any) =>
      done({ token: null, reason: String(e?.error ?? "Push registration failed.") }),
    );
    Promise.resolve(plugin.register()).catch((e: any) =>
      done({ token: null, reason: String(e?.message ?? e) }),
    );
    setTimeout(() => done({ token: null, reason: "Push registration timed out." }), 15000);
  });
}
