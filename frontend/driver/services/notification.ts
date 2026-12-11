/** notificationService: in-app notifications and delivery preferences. */
import { APP_MODE } from "@shared/driver/config";
import type { Notification, NotificationPrefs } from "@shared/driver/types";
import { request } from "./http";
import { requireUserId } from "./mock/session";
import { latency, load, mutate } from "./mock/store";

export interface NotificationService {
  list(): Promise<Notification[]>;
  unreadCount(): Promise<number>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  getPrefs(): Promise<NotificationPrefs>;
  setPrefs(p: NotificationPrefs): Promise<NotificationPrefs>;
}

export const DEFAULT_PREFS: NotificationPrefs = { push: true, email: true, sms: false, reminders: true, marketing: false };

export const mockNotifications: NotificationService = {
  async list() {
    await latency(250);
    const uid = requireUserId();
    return load().notifications.filter((n) => n.user_id === uid).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map(({ user_id: _u, ...n }) => n);
  },
  async unreadCount() {
    const uid = load().sessionUserId;
    return uid ? load().notifications.filter((n) => n.user_id === uid && !n.read_at).length : 0;
  },
  async markRead(id) {
    const uid = requireUserId();
    mutate((s) => s.notifications.filter((n) => n.id === id && n.user_id === uid).forEach((n) => (n.read_at ??= new Date().toISOString())));
  },
  async markAllRead() {
    const uid = requireUserId();
    mutate((s) => s.notifications.filter((n) => n.user_id === uid).forEach((n) => (n.read_at ??= new Date().toISOString())));
  },
  async getPrefs() {
    await latency(150);
    return load().prefs[requireUserId()] ?? DEFAULT_PREFS;
  },
  async setPrefs(p) {
    await latency(250);
    const uid = requireUserId();
    mutate((s) => void (s.prefs[uid] = p));
    return p;
  },
};

export const sharedNotifications: NotificationService = {
  list: () => request<Notification[]>("/driver/notifications"),
  unreadCount: async () => (await request<{ count: number }>("/driver/notifications/unread-count")).count,
  async markRead(id) {
    await request(`/driver/notifications/${id}/read`, { method: "POST" });
  },
  async markAllRead() {
    await request("/driver/notifications/read-all", { method: "POST" });
  },
  getPrefs: () => request<NotificationPrefs>("/driver/notification-preferences"),
  setPrefs: (p) => request<NotificationPrefs>("/driver/notification-preferences", { method: "PUT", body: p }),
};

export const notificationService: NotificationService = APP_MODE === "shared" ? sharedNotifications : mockNotifications;
