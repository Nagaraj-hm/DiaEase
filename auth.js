
document.addEventListener("DOMContentLoaded", function () {

    // REGISTRATION
    const registerForm = document.getElementById("registerForm");

    if (registerForm) {
        registerForm.addEventListener("submit", async function (event) {
            event.preventDefault();

            const fullName = document.getElementById("fullName").value.trim();
            const email = document.getElementById("email").value.trim();
            const mobile = document.getElementById("mobile").value.trim();
            const password = document.getElementById("password").value;
            const confirmPassword = document.getElementById("confirmPassword").value;

            if (password !== confirmPassword) {
                alert("Passwords do not match!");
                return;
            }

            try {
                const response = await fetch("/api/register", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        fullName,
                        email,
                        mobile,
                        password
                    })
                });

                const result = await response.json();

                alert(result.message);

                if (response.ok) {
                    window.location.href = "login.html";
                }

            } catch (error) {
                alert("Unable to connect to the server. Please try again.");
            }
        });
    }

    // LOGIN
    const loginForm = document.getElementById("loginForm");

    if (loginForm) {
        loginForm.addEventListener("submit", async function (event) {
            event.preventDefault();

            const mobile = document.getElementById("mobile").value.trim();
            const password = document.getElementById("password").value;

            try {
                const response = await fetch("/api/login", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mobile, password })
                });

                const result = await response.json();

                alert(result.message);

                if (response.ok) {
                    window.location.href = "dashboard.html";
                }

            } catch (error) {
                alert("Unable to connect to the server. Please try again.");
            }
        });
    }

});


// USER PROFILE
const profileForm = document.getElementById("profileForm");

if (profileForm) {
    const profileMessage = document.getElementById("profileMessage");

    // Load saved profile details
    async function loadProfile() {
        try {
            const response = await fetch("/api/profile");

            if (!response.ok) {
                profileMessage.textContent = "Please log in to view your profile.";
                return;
            }

            const profile = await response.json();

            document.getElementById("fullName").value = profile.fullName || "";
            document.getElementById("age").value = profile.age || "";
            document.getElementById("diabetesType").value = profile.diabetesType || "";
            document.getElementById("medicine").value = profile.medicine || "";
            document.getElementById("routine").value = profile.routine || "";

        } catch (error) {
            profileMessage.textContent = "Unable to load profile.";
        }
    }

    // Save profile details
    profileForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const profileData = {
            fullName: document.getElementById("fullName").value.trim(),
            age: document.getElementById("age").value,
            diabetesType: document.getElementById("diabetesType").value,
            medicine: document.getElementById("medicine").value.trim(),
            routine: document.getElementById("routine").value.trim()
        };

        try {
            const response = await fetch("/api/profile", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(profileData)
            });

            const result = await response.json();
            profileMessage.textContent = result.message;

        } catch (error) {
            profileMessage.textContent = "Unable to save profile.";
        }
    });

    loadProfile();
}


// MEDICINE REMINDERS
const reminderForm = document.getElementById("reminderForm");

if (reminderForm) {
    const reminderList = document.getElementById("reminderList");
    const reminderMessage = document.getElementById("reminderMessage");

    // Load saved reminders
    async function loadReminders() {
        try {
            const response = await fetch("/api/reminders");

            if (!response.ok) {
                reminderMessage.textContent = "Please log in to view reminders.";
                return;
            }

            const reminders = await response.json();
            reminderList.innerHTML = "";

            reminders.forEach(reminder => {
                const item = document.createElement("div");

                item.textContent =
                    `${reminder.medicineName} — ${reminder.dosage || "Dosage not entered"} — ${
                        Array.isArray(reminder.reminderTimes)
                            ? reminder.reminderTimes.join(", ")
                            : reminder.reminderTime || "No time saved"
                    } — ${reminder.frequency}`;

                const deleteButton = document.createElement("button");
                deleteButton.textContent = "Delete";

                deleteButton.addEventListener("click", async function () {
                    if (!confirm("Are you sure you want to delete this medicine reminder?")) {
                        return;
                    }

                    try {
                        const response = await fetch(`/api/reminders/${reminder.id}`, {
                            method: "DELETE"
                        });

                        const result = await response.json();

                        reminderMessage.textContent = result.message;

                        if (response.ok) {
                            loadReminders();
                        }

                    } catch (error) {
                        reminderMessage.textContent = "Unable to delete reminder.";
                    }
                });

                item.appendChild(deleteButton);
                reminderList.appendChild(item);
            });

        } catch (error) {
            reminderMessage.textContent = "Unable to load reminders.";
        }
    }


    // AUTOMATIC PUSH SUBSCRIPTION CHECK
    async function ensurePushSubscription() {

        if (
            !("serviceWorker" in navigator) ||
            !("PushManager" in window) ||
            !("Notification" in window)
        ) {
            throw new Error("Push notifications are not supported in this browser.");
        }

        let permission = Notification.permission;

        if (permission === "default") {
            permission = await Notification.requestPermission();
        }

        if (permission !== "granted") {
            throw new Error("Please allow notifications in your browser.");
        }

        const registration = await navigator.serviceWorker.ready;

        let subscription = await registration.pushManager.getSubscription();

        // Create subscription if it does not exist
        if (!subscription) {
            const keyResponse = await fetch("/api/vapid-public-key");
            const keyData = await keyResponse.json();

            if (!keyResponse.ok || !keyData.publicKey) {
                throw new Error("Unable to get notification key.");
            }

            function urlBase64ToUint8Array(base64String) {
                const padding = "=".repeat(
                    (4 - base64String.length % 4) % 4
                );

                const base64 = (base64String + padding)
                    .replace(/-/g, "+")
                    .replace(/_/g, "/");

                const rawData = window.atob(base64);

                return Uint8Array.from(rawData, char =>
                    char.charCodeAt(0)
                );
            }

            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
            });
        }

        // Save or update subscription in MongoDB
        const saveResponse = await fetch("/api/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(subscription)
        });

        const result = await saveResponse.json();

        if (!saveResponse.ok) {
            throw new Error(result.message || "Unable to save subscription.");
        }
    }


    // ADD A NEW REMINDER
    reminderForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const reminderData = {
            medicineName: document.getElementById("medicineName").value.trim(),
            dosage: document.getElementById("dosage").value.trim(),
            reminderTimes: [
                document.getElementById("reminderTime1").value,
                document.getElementById("reminderTime2").value,
                document.getElementById("reminderTime3").value
            ].filter(Boolean),
            frequency: document.getElementById("frequency").value
        };

        try {
            const response = await fetch("/api/reminders", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(reminderData)
            });

            const result = await response.json();

            if (!response.ok) {
                reminderMessage.textContent =
                    result.message || "Unable to save reminder.";
                return;
            }

            reminderForm.reset();
            await loadReminders();

            // Automatically check and save push subscription
            try {
                await ensurePushSubscription();

                reminderMessage.textContent =
                    "Reminder saved! Medicine notifications are ready.";

            } catch (notificationError) {
                console.error("Notification setup error:", notificationError);

                reminderMessage.textContent =
                    "Reminder saved, but notifications could not be enabled. " +
                    notificationError.message;
            }

        } catch (error) {
            console.error("Reminder error:", error);
            reminderMessage.textContent = "Unable to save reminder.";
        }
    });

    loadReminders();
}


// MEDICINE SOUND ALARM
let lastAlarmKey = "";

async function checkMedicineSoundAlarm() {
    try {
        const response = await fetch("/api/reminders");

        if (!response.ok) return;

        const reminders = await response.json();

        const now = new Date();

        const currentTime =
            String(now.getHours()).padStart(2, "0") + ":" +
            String(now.getMinutes()).padStart(2, "0");

        reminders.forEach(reminder => {
            if (
                Array.isArray(reminder.reminderTimes) &&
                reminder.reminderTimes.includes(currentTime)
            ) {
                const alarmKey = reminder.id + "-" + currentTime;

                if (lastAlarmKey !== alarmKey) {
                    lastAlarmKey = alarmKey;

                    document.getElementById("alarmMedicineName").textContent =
                        reminder.medicineName;

                    document.getElementById("medicineAlarm").style.display =
                        "block";

                    const sound =
                        document.getElementById("medicineAlarmSound");

                    sound.play().catch(error => {
                        console.log("Please interact with the page to enable sound.");
                    });
                }
            }
        });

    } catch (error) {
        console.error("Sound alarm error:", error);
    }
}


function stopMedicineAlarm() {
    const sound = document.getElementById("medicineAlarmSound");

    sound.pause();
    sound.currentTime = 0;

    document.getElementById("medicineAlarm").style.display = "none";
}


if (
    document.getElementById("medicineAlarm") &&
    document.getElementById("medicineAlarmSound")
) {
    setInterval(checkMedicineSoundAlarm, 5000);
    checkMedicineSoundAlarm();
}


// ENABLE / DISABLE MEDICINE PUSH NOTIFICATIONS
const enableNotificationsButton =
    document.getElementById("enableNotifications");

if (enableNotificationsButton) {

    async function getRegistration() {
        return await navigator.serviceWorker.ready;
    }

    async function updateButton() {
        const registration = await getRegistration();
        const subscription = await registration.pushManager.getSubscription();

        enableNotificationsButton.textContent = subscription
            ? "Disable Medicine Notifications"
            : "Enable Medicine Notifications";
    }

    enableNotificationsButton.addEventListener("click", async function () {
        try {
            if (
                !("serviceWorker" in navigator) ||
                !("PushManager" in window)
            ) {
                alert("Push notifications are not supported in this browser.");
                return;
            }

            const registration = await getRegistration();

            let subscription = await registration.pushManager.getSubscription();

            // TURN OFF
            if (subscription) {
                const response = await fetch("/api/subscribe", {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        endpoint: subscription.endpoint
                    })
                });

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(result.message);
                }

                await subscription.unsubscribe();

                alert("Medicine notifications disabled.");
                await updateButton();
                return;
            }

            // TURN ON
            const permission = await Notification.requestPermission();

            if (permission !== "granted") {
                alert("Please allow notifications in your browser.");
                return;
            }

            const keyResponse = await fetch("/api/vapid-public-key");
            const keyData = await keyResponse.json();

            if (!keyResponse.ok || !keyData.publicKey) {
                throw new Error("Unable to get notification key.");
            }

            function urlBase64ToUint8Array(base64String) {
                const padding = "=".repeat((4 - base64String.length % 4) % 4);

                const base64 = (base64String + padding)
                    .replace(/-/g, "+")
                    .replace(/_/g, "/");

                const rawData = window.atob(base64);

                return Uint8Array.from(rawData, char => char.charCodeAt(0));
            }

            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
            });

            const saveResponse = await fetch("/api/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(subscription)
            });

            const result = await saveResponse.json();

            if (!saveResponse.ok) {
                throw new Error(result.message);
            }

            alert("Medicine notifications enabled successfully!");

            await updateButton();

        } catch (error) {
            console.error("Notification error:", error);

            alert("Unable to change notification settings: " + error.message);
        }
    });

    updateButton();
}
// Dia Ease website activity heartbeat
setInterval(() => {
    fetch("/api/website-status", {
        method: "POST"
    }).catch(error => {
        console.error("Website status error:", error);
    });
}, 10000);