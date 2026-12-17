
self.addEventListener("push", function (event) {
    let data = {
        title: "Dia Ease Medicine Reminder",
        body: "It's time to take your medicine."
    };

    if (event.data) {
        try {
            data = { ...data, ...event.data.json() };
        } catch (error) {
            data.body = event.data.text();
        }
    }

    event.waitUntil(
        self.registration.showNotification(data.title, {
            body: data.body,
            icon: "/icon.png"
        })
    );
});

self.addEventListener("notificationclick", function (event) {
    event.notification.close();

    event.waitUntil(
        clients.openWindow("/reminders.html")
    );
});
