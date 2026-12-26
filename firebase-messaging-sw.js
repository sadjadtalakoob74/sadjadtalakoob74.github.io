/* Abrak Studio admin console: FCM background notifications. */
importScripts("https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyA4LS0yzfirdPj6namBSovb984vKdm1i4w",
  authDomain: "abrak-studio-site.firebaseapp.com",
  projectId: "abrak-studio-site",
  storageBucket: "abrak-studio-site.firebasestorage.app",
  messagingSenderId: "882895803627",
  appId: "1:882895803627:web:421e3987e3f5148d231aae",
});

const messaging = firebase.messaging();

// Messages are data-only (see supabase/functions/_shared/fcm.ts), so we draw
// the notification ourselves: exactly one per push.
messaging.onBackgroundMessage((payload) => {
  const d = payload.data || {};
  self.registration.showNotification(d.title || "Abrak Studio", {
    body: d.body || "",
    icon: "/favicon-192.png",
    badge: "/favicon-192.png",
    tag: d.ticket_id || d.kind || "abrak",
    data: { path: d.console_path || "/console/" },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.path || "/console/", self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.startsWith(self.location.origin + "/console") && "focus" in w) {
          w.postMessage({ type: "open", url });
          return w.focus();
        }
      }
      return clients.openWindow ? clients.openWindow(url) : undefined;
    }),
  );
});
