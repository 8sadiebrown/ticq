self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : { title: "Ticq", body: "Your 7am Brief is ready.", url: "/brief" };
  event.waitUntil(
    self.registration.showNotification(data.title || "Ticq", {
      body: data.body || "Your 7am Brief is ready.",
      icon: "/pwa/192",
      data: { url: data.url || "/brief" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/brief";
  event.waitUntil(clients.openWindow(url));
});
