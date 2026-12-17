
// Dia Ease - JavaScript

// Automatically display the current year
const yearElement = document.getElementById("year");

if (yearElement) {
    yearElement.textContent = new Date().getFullYear();
}

// Display a welcome message when the page loads
window.addEventListener("load", function () {
    console.log("Welcome to Dia Ease!");
    console.log("Your Diabetes Care Website is Ready.");
});
// Dia Ease - Blood Sugar Records

const sugarForm = document.getElementById("sugarForm");

if (sugarForm) {

    const sugarMessage = document.getElementById("sugarMessage");
    const historySection = document.querySelector(".sugar-history");

let sugarChart = null;
    // Load saved readings
    async function loadSugarRecords() {
        try {
            const response = await fetch("/api/sugar-records");
            const records = await response.json();

            if (!response.ok) {
                throw new Error(records.message || "Unable to load readings.");
            }
            // Display blood sugar chart
const chartCanvas = document.getElementById("sugarChart");

if (chartCanvas && typeof Chart !== "undefined") {
    const labels = records.map(record =>
        record.readingDate + " " + record.readingTime
    );

    const levels = records.map(record =>
        Number(record.sugarLevel)
    );

    if (sugarChart) {
        sugarChart.destroy();
    }

    sugarChart = new Chart(chartCanvas, {
    type: "line",
    data: {
        labels: labels,
        datasets: [{
            label: "Blood Sugar (mg/dL)",
            data: levels,
            borderColor: "#2563eb",
            backgroundColor: "rgba(37, 99, 235, 0.15)",
            borderWidth: 4,
            pointRadius: 7,
            pointHoverRadius: 10,
            pointBackgroundColor: "#1d4ed8",
            pointBorderWidth: 2,
            tension: 0.3,
            fill: true
        }]
    },
    plugins: [ChartDataLabels],
    options: {
        responsive: true,
        
plugins: {
    datalabels: {
        display: true,
        color: "#111827",
        anchor: "end",
        align: function(context) {
            return context.dataIndex % 2 === 0 ? "top" : "bottom";
        },
        offset: 8,
        font: {
            weight: "bold",
            size: 8
        },
        formatter: function(value) {
            return value + " mg/dL";
        }
    },
    legend: {
        labels: {
            font: {
                weight: "bold",
                size: 13
            }
        }
    }
},

        scales: {
            y: {
                beginAtZero: true,
                ticks: {
                    color: "#111827",
                    font: {
                        weight: "bold",
                        size: 13
                    }
                },
                title: {
                    display: true,
                    text: "Blood Sugar (mg/dL)",
                    font: {
                        weight: "bold",
                        size: 14
                    }
                }
            },
            x: {
                ticks: {
                    color: "#111827",
                    font: {
                        weight: "bold",
                        size: 12
                    }
                },
                title: {
                    display: true,
                    text: "Date and Time",
                    font: {
                        weight: "bold",
                        size: 14
                    }
                }
            }
        }
    }
});
}

            historySection.innerHTML = "<h3>Reading History</h3>";

            if (records.length === 0) {
                historySection.innerHTML += "<p>No readings saved yet.</p>";
                return;
            }

            records.slice().reverse().forEach(record => {
                const item = document.createElement("div");

                const heading = document.createElement("h4");
                heading.textContent = record.sugarLevel + " mg/dL";

                const details = document.createElement("p");
                details.textContent =
                    record.readingType + " | " +
                    record.readingDate + " | " +
                    record.readingTime;

                const notes = document.createElement("p");
                notes.textContent = record.sugarNotes || "";

               
const recordInfo = document.createElement("div");
recordInfo.className = "sugar-record-info";

recordInfo.appendChild(heading);
recordInfo.appendChild(details);
recordInfo.appendChild(notes);

item.className = "sugar-record-item";
item.appendChild(recordInfo);

// Delete button
const deleteButton = document.createElement("button");
deleteButton.textContent = "Delete";
deleteButton.className = "sugar-delete-btn";

deleteButton.addEventListener("click", async function () {
    if (!confirm("Are you sure you want to delete this reading?")) {
        return;
    }

    try {
        const response = await fetch(
            `/api/sugar-records/${record.id}`,
            { method: "DELETE" }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Unable to delete reading.");
        }

        sugarMessage.textContent = result.message;
        loadSugarRecords();

    } catch (error) {
        sugarMessage.textContent = error.message;
    }
});

item.appendChild(deleteButton);
historySection.appendChild(item);

            });

        } catch (error) {
            sugarMessage.textContent = error.message;
        }
    }

    // Save a new reading
    sugarForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const reading = {
            sugarLevel: document.getElementById("sugarLevel").value,
            readingType: document.getElementById("readingType").value,
            readingDate: document.getElementById("readingDate").value,
            readingTime: document.getElementById("readingTime").value,
            sugarNotes: document.getElementById("sugarNotes").value
        };

        try {
            const response = await fetch("/api/sugar-records", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(reading)
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.message || "Unable to save reading.");
            }

            sugarMessage.textContent = result.message;
            sugarForm.reset();

            loadSugarRecords();

        } catch (error) {
            sugarMessage.textContent = error.message;
        }
    });

    loadSugarRecords();
}
