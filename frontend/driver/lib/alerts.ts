/**
 * Browser alerts for "booked / not booked" and queue offers, shown only when
 * the driver turned them on. In-app notifications and toasts always happen;
 * this adds a system notification on top. Push while the app is closed needs
 * the backend's web push (FCM/VAPID) later.
 */
export function alertsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}
export function alertsEnabled() {
  return alertsSupported() && Notification.permission === "granted";
}
export async function enableAlerts() {
  if (!alertsSupported()) return false;
  return (await Notification.requestPermission()) === "granted";
}
export function localAlert(title: string, body: string) {
  if (!alertsEnabled()) return;
  try { new Notification(title, { body, icon: "/icons/icon-192.png", tag: title }); } catch { /* some browsers only allow it from a service worker */ }
}
