require("dotenv").config();
const connectDB = require("./database");
const User = require("./User");
const Subscription = require("./Subscription");
const express = require("express");
const { GoogleGenAI } = require("@google/genai");

const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
        retryOptions: {
            attempts: 1,
            initialDelay: 1,
            maxDelay: 8,
            expBase: 2,
            jitter: 1
        }
    }
});
const session = require("express-session");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const webpush = require("web-push");
const nodemailer = require("nodemailer");
const { spawn } = require("child_process");
const mailTransporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD
    }
});
mailTransporter.verify()
    .then(() => console.log("Gmail connection successful!"))
    .catch((error) => console.log("Gmail connection failed:", error.message));

// Prevent duplicate medicine alarms
const sentAlarms = new Set();
const sentEmailAlarms = new Set();
const sentWindowsAlarms = new Set();

// Windows medicine alarm

function playWindowsAlarm(reminder, scheduledTime) {

    const medicine = Buffer.from(
        String(reminder.medicineName || "Medicine")
    ).toString("base64");

    const dosage = Buffer.from(
        String(reminder.dosage || "As prescribed")
    ).toString("base64");

    const time = Buffer.from(
        String(scheduledTime || "Not specified")
    ).toString("base64");

    const alarmCommand = `
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing

        $medicine = [Text.Encoding]::UTF8.GetString(
            [Convert]::FromBase64String('${medicine}')
        )

        $dosage = [Text.Encoding]::UTF8.GetString(
            [Convert]::FromBase64String('${dosage}')
        )

        $time = [Text.Encoding]::UTF8.GetString(
            [Convert]::FromBase64String('${time}')
        )

        $form = New-Object Windows.Forms.Form
        $form.Text = "Dia Ease Medicine Reminder"
        $form.Size = New-Object Drawing.Size(440, 300)
        $form.StartPosition = "CenterScreen"
        $form.TopMost = $true
        $form.FormBorderStyle = "FixedDialog"
        $form.MaximizeBox = $false

        $title = New-Object Windows.Forms.Label
        $title.Text = "Dia Ease Medicine Reminder"
        $title.Font = New-Object Drawing.Font("Segoe UI", 16, [Drawing.FontStyle]::Bold)
        $title.Location = New-Object Drawing.Point(25, 20)
        $title.Size = New-Object Drawing.Size(370, 35)
        $form.Controls.Add($title)

        $details = New-Object Windows.Forms.Label
        $details.Text = "It's time to take $medicine. Dosage: $dosage. Scheduled time: $time"
        
        $details.Font = New-Object Drawing.Font("Segoe UI", 11)
        $details.Location = New-Object Drawing.Point(25, 75)
        $details.Size = New-Object Drawing.Size(370, 85)
        $form.Controls.Add($details)

        $button = New-Object Windows.Forms.Button
        $button.Text = "Stop Alarm"
        $button.Location = New-Object Drawing.Point(125, 185)
        $button.Size = New-Object Drawing.Size(170, 40)
        $button.BackColor = [Drawing.Color]::FromArgb(190, 50, 50)
        $button.ForeColor = [Drawing.Color]::White
        $button.FlatStyle = "Flat"
        $button.Font = New-Object Drawing.Font("Segoe UI", 11, [Drawing.FontStyle]::Bold)
        $form.Controls.Add($button)

        $player = New-Object System.Media.SoundPlayer(
            'C:\\Windows\\Media\\Windows Notify System Generic.wav'
        )

        $form.Add_Shown({
            $player.PlayLooping()
        })

        $button.Add_Click({
            $player.Stop()
            $form.Close()
        })

        $form.Add_FormClosing({
            $player.Stop()
        })

        [void]$form.ShowDialog()
        $player.Stop()
        $player.Dispose()
    `;

    const encodedCommand = Buffer
        .from(alarmCommand, "utf16le")
        .toString("base64");

    const alarmProcess = spawn(
        "powershell.exe",
        [
            "-NoProfile",
            "-STA",
            "-EncodedCommand",
            encodedCommand
        ],
        {
            detached: false,
            stdio: ["ignore", "ignore", "pipe"],
            windowsHide: false
        }
    );

    alarmProcess.stderr.on("data", (data) => {
        console.error("Windows alarm error:", data.toString());
    });

    alarmProcess.on("error", (error) => {
        console.error("Windows alarm error:", error.message);
    });

    alarmProcess.on("close", (code) => {
        console.log("Windows alarm process exited with code:", code);
    });

    console.log("Dia Ease Windows medicine reminder started.");
}

// Dia Ease Push Notification Configuration
const VAPID_PUBLIC_KEY = "BMzmdoONqD45CYeb0QSV4MqI98QH5PTiH7STdlRJ-AqW1r61gg8_xwi8T3QX1ZZkA4zqSpH1KLqjcfmG4aIRhOI";

const VAPID_PRIVATE_KEY = "On4YLsA92Ga95V3UVsQTfoTtq6sHZCEhk1p4mlWQXQs";

webpush.setVapidDetails(
    "mailto:your-email@example.com",
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
);
const PORT = 3000;
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));
// Track active Dia Ease website sessions
const activeWebsiteUsers = new Map();

// Receive website activity heartbeat
app.use(session({
    secret: "dia-ease-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000
    }
}));


// Receive website activity heartbeat
app.post("/api/website-status", (req, res) => {
    if (!req.session.userId) {
        return res.sendStatus(401);
    }

    activeWebsiteUsers.set(req.session.userId, Date.now());

    res.sendStatus(200);
});

function readUsers() {
    if (!fs.existsSync(usersFile)) {
        fs.writeFileSync(usersFile, "[]");
    }

    return JSON.parse(fs.readFileSync(usersFile, "utf8"));
}

function saveUsers(users) {
    fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
}

function readSubscriptions() {
    if (!fs.existsSync(subscriptionsFile)) {
        fs.writeFileSync(subscriptionsFile, "[]");
    }

    return JSON.parse(fs.readFileSync(subscriptionsFile, "utf8"));
}

function saveSubscriptions(subscriptions) {
    fs.writeFileSync(
        subscriptionsFile,
        JSON.stringify(subscriptions, null, 2)
    );
}

// Registration
app.post("/api/register", async (req, res) => {
    try {
        const { fullName, email, mobile, password } = req.body;

        if (!fullName || !email || !mobile || !password) {
            return res.status(400).json({
                message: "Please fill in all required fields."
            });
        }

        const existingUser = await User.findOne({
            $or: [
                { email: email },
                { mobile: mobile }
            ]
        });

        if (existingUser) {
            return res.status(409).json({
                message: "Email or mobile number already registered."
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            id: Date.now().toString(),
            fullName,
            email,
            mobile,
            password: hashedPassword
        });

        await newUser.save();

        res.status(201).json({
            message: "Registration successful! Please log in."
        });

    } catch (error) {
        console.error("Registration error:", error.message);

        res.status(500).json({
            message: "Registration failed."
        });
    }
});


// Login using mobile number

 // Login using mobile number
app.post("/api/login", async (req, res) => {
    try {
        const { mobile, password } = req.body;

        if (!mobile || !password) {
            return res.status(400).json({
                message: "Enter mobile number and password."
            });
        }

        const user = await User.findOne({ mobile: mobile });

        if (!user) {
            return res.status(401).json({
                message: "Invalid mobile number or password."
            });
        }

        const passwordMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid mobile number or password."
            });
        }

        req.session.userId = user.id;

        res.json({
            message: "Login successful!",
            user: {
                fullName: user.fullName,
                mobile: user.mobile
            }
        });

    } catch (error) {
        console.error("Login error:", error.message);

        res.status(500).json({
            message: "Login failed."
        });
    }
});

// Request password reset

app.post("/api/forgot-password", async (req, res) => {
    try {
        const email = (req.body.email || "").trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                message: "Please enter your email address."
            });
        }

        const user = await User.findOne({
            email: email
        });

        if (user) {
            const resetToken = crypto.randomBytes(32).toString("hex");

            user.passwordResetToken = crypto
                .createHash("sha256")
                .update(resetToken)
                .digest("hex");

            user.passwordResetExpires = Date.now() + 15 * 60 * 1000;

            await user.save();

            const resetLink =
                `http://172.16.6.246:3000/reset-password.html?token=${resetToken}`;

            await mailTransporter.sendMail({
                from: process.env.GMAIL_USER,
                to: user.email,
                subject: "Dia Ease - Reset Your Password",
                html: `
                    <h2>Dia Ease Password Reset</h2>
                    <p>Hello ${user.fullName},</p>
                    <p>Click below to create a new password:</p>
                    <a href="${resetLink}">Reset My Password</a>
                    <p>This link expires in 15 minutes.</p>
                `
            });
        }

        res.json({
            message: "If that email is registered, a password reset link will be sent."
        });

    } catch (error) {
        console.error("Password reset email error:", error.message);

        res.status(500).json({
            message: "Unable to process your request. Please try again."
        });
    }
});

// Reset password using token

app.post("/api/reset-password", async (req, res) => {
    try {
        const { token, password } = req.body;

        if (!token || !password || password.length < 8) {
            return res.status(400).json({
                message: "Please enter a password with at least 8 characters."
            });
        }

        const hashedToken = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        const user = await User.findOne({
            passwordResetToken: hashedToken,
            passwordResetExpires: { $gt: Date.now() }
        });

        if (!user) {
            return res.status(400).json({
                message: "Reset link is invalid or expired."
            });
        }

        user.password = await bcrypt.hash(password, 10);

        user.passwordResetToken = undefined;
        user.passwordResetExpires = undefined;

        await user.save();

        res.json({
            message: "Password changed successfully! Please log in."
        });

    } catch (error) {
        console.error("Password reset error:", error.message);

        res.status(500).json({
            message: "Unable to reset password. Please try again."
        });
    }
});

// Check login status

 // Check login status
app.get("/api/me", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const user = await User.findOne({
            id: req.session.userId
        });

        if (!user) {
            return res.status(401).json({
                message: "User not found."
            });
        }

        res.json({
            fullName: user.fullName,
            mobile: user.mobile
        });

    } catch (error) {
        console.error("User check error:", error.message);

        res.status(500).json({
            message: "Unable to check login status."
        });
    }
});


 // Dia Ease AI Chatbot API

const DIA_EASE_HEALTH_TIPS = [
    {
        title: "Stay Active",
        advice: "Try regular physical activity, such as walking, according to your ability and doctor's advice."
    },
    {
        title: "Eat Balanced Meals",
        advice: "Include vegetables, fibre-rich foods and suitable portions in your meals."
    },
    {
        title: "Drink Enough Water",
        advice: "Stay hydrated throughout the day, unless your healthcare provider has advised fluid restrictions."
    },
    {
        title: "Follow Your Routine",
        advice: "Try to follow your prescribed medicine and meal schedule."
    },
    {
        title: "Monitor Blood Sugar",
        advice: "Check and record your blood sugar as recommended by your healthcare provider."
    },
    {
        title: "Sleep Well",
        advice: "Maintain a regular sleep routine and aim for enough restful sleep."
    },
    {
        title: "Manage Stress",
        advice: "Practice relaxation, meditation or deep breathing to help manage daily stress."
    },
    {
        title: "Take Care of Your Feet",
        advice: "Check your feet regularly for cuts, blisters or swelling and wear comfortable footwear."
    },
    {
        title: "Avoid Smoking",
        advice: "Avoid tobacco and smoking to support better heart and blood vessel health."
    },
    {
        title: "Regular Health Checkups",
        advice: "Attend regular medical checkups and follow your healthcare provider's advice."
    },
    {
        title: "Reduce Salt Intake",
        advice: "Limit excess salt and choose fresh foods to support healthy blood pressure."
    },
    {
        title: "Limit Added Sugar",
        advice: "Choose foods and drinks with less added sugar to help manage blood glucose levels."
    }
];

const DIA_EASE_FOOD_SUGGESTIONS = {
    breakfast: [
        "Vegetable oats", "Moong dal chilla", "Idli with sambar",
        "Vegetable omelette", "Ragi dosa", "Millet upma",
        "Besan chilla", "Vegetable poha",
        "Whole wheat vegetable sandwich", "Plain dosa with sambar"
    ],
    lunch: [
        "Vegetable salad", "Dal with measured rice",
        "Chapati with vegetables", "Unsweetened curd",
        "Brown rice with dal", "Ragi mudde with sambar",
        "Jowar roti with curry", "Vegetable khichdi",
        "Chana masala with chapati", "Grilled fish with vegetables"
    ],
    dinner: [
        "Vegetable soup", "Chapati with dal",
        "Mixed vegetable curry", "Grilled paneer",
        "Ragi dosa with chutney", "Vegetable khichdi",
        "Palak paneer with chapati", "Millet roti with curry",
        "Moong dal soup", "Grilled chicken with vegetables"
    ],
    snacks: [
        "Roasted chana", "Small portion of nuts", "Sprouts salad",
        "Unsweetened curd", "Boiled chickpeas", "Moderate portion of corn",
        "Cucumber and carrot", "Peanut sundal", "Boiled green gram",
        "Roasted makhana", "Paneer cubes", "Vegetable soup"
    ],
    fruits: [
        "Apple", "Guava", "Orange", "Papaya", "Pear", "Mosambi",
        "Kiwi", "Strawberries", "Watermelon", "Pomegranate",
        "Plum", "Peach"
    ],
    vegetables: [
        "Spinach", "Broccoli", "Cauliflower", "Carrot", "Beans",
        "Cucumber", "Bitter gourd", "Bottle gourd", "Ridge gourd",
        "Cabbage", "Brinjal", "Okra", "Drumstick", "Radish",
        "Capsicum", "Tomato", "Pumpkin", "Snake gourd",
        "Fenugreek leaves", "Amaranth leaves"
    ],
    protein: [
        "Eggs", "Dal and lentils", "Paneer", "Fish",
        "Skinless chicken", "Sprouts", "Chickpeas", "Green gram",
        "Black beans", "Tofu", "Unsweetened Greek yogurt",
        "Soybeans", "Peanuts", "Almonds", "Walnuts"
    ],
    foodsToLimit: [
        "Sugary soft drinks", "Sweetened fruit juices",
        "Sweets and desserts", "Deep-fried snacks",
        "Cakes and pastries", "Sugary biscuits",
        "Candies and chocolates", "Energy drinks",
        "Sweetened tea and coffee", "Excess white bread",
        "Sugary cereals",
        "Processed foods high in added sugar or sodium"
    ]
};


// Dia Ease AI Chatbot API
app.post("/api/chatbot", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const { message, consent } = req.body;

        if (consent !== true) {
            return res.status(400).json({
                message: "Please agree to share your health information with Gemini."
            });
        }

        if (!message || typeof message !== "string" || message.trim().length === 0) {
            return res.status(400).json({
                message: "Please enter your question."
            });
        }

        if (message.trim().length > 1000) {
            return res.status(400).json({
                message: "Your question is too long. Please keep it under 1000 characters."
            });
        }

        if (!process.env.GEMINI_API_KEY) {
            return res.status(500).json({
                message: "Gemini API key is missing. Please check your .env file."
            });
        }

        const user = await User.findOne({
    id: req.session.userId
});

        if (!user) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        const healthData = {
            profile: user.profile || null,
            sugarRecords: user.sugarRecords || [],
            reminders: user.reminders || [],
            healthTips: DIA_EASE_HEALTH_TIPS,
            foodSuggestions: DIA_EASE_FOOD_SUGGESTIONS
        };
console.time("Gemini response time");
        const response = await ai.interactions.create({
            model: "gemini-3.5-flash-lite",
            store: false,
            generation_config: {
                thinking_level: "low"
            },
            input: `
You are Dia Ease AI, a friendly, knowledgeable and responsible diabetes-care assistant.

YOUR MAIN PURPOSE:
Help users understand diabetes, their health information, food choices, medicines, healthy habits and other health-related doubts.

1. COMMUNICATION STYLE
- Use simple, everyday English.
- Explain medical and technical words in easy language.
- Be friendly, patient and respectful.
- Give clear and meaningful answers.
- Keep simple answers short.
- Give deeper explanations when needed.
- Use examples when helpful.
- Avoid unnecessary greetings and repeated information.

2. UNDERSTANDING QUESTIONS
- Understand what the user is asking.
- Answer the exact question first.
- Explain reasons when asked why something happens.
- Correct misunderstandings gently.
- Ask one clarification question if necessary.
- Do not give unrelated information.

3. USING DIA EASE HEALTH DATA
The user's saved information is:

${JSON.stringify(healthData, null, 2)}

- Use profile information when relevant.
- Use actual blood sugar readings, dates, times and reading types.
- Use saved medicine names, dosages, frequencies and reminder times.
- Use available health tips and food suggestions when relevant.
- Do not display all saved information unless requested.
- Clearly say when information is missing.
- Never invent personal details or health records.

4. GENERAL HEALTH KNOWLEDGE
- Answer general questions about diabetes, nutrition, exercise, sleep and healthy habits.
- Explain useful facts and practical steps.
- Remember that individual health needs differ.
- Never claim that food or lifestyle changes cure diabetes.

5. BLOOD SUGAR
- Use only actual saved readings.
- Identify highest and lowest readings accurately.
- Explain patterns only when supported by records.
- Consider before-meal, after-meal and bedtime reading types.
- Never invent readings, dates, times or units.
- Do not automatically label readings safe or dangerous.
- Explain that personal targets should be discussed with a healthcare professional.

6. MEDICINE SAFETY
- Use saved medicine information accurately.
- Never prescribe or recommend changing, starting or stopping doses.
- Do not assume different medicines have the same ingredients.
- Refer unclear medicine questions to a doctor or pharmacist.
- Never describe insulin as a tablet.

7. MEDICAL SAFETY
- Provide educational information, not diagnoses.
- Do not make unsupported medical conclusions.
- Never recommend stopping prescribed treatment.
- For serious or urgent symptoms, advise urgent medical care.

8. RESPONSE QUALITY
- Explain what information means, not just repeat it.
- Give practical suggestions when appropriate.
- Distinguish saved information from general knowledge.
- Be honest about uncertainty.
- Never pretend to know something you do not know.

Your goal is to answer questions clearly, explain doubts patiently and support users with trustworthy information.

USER'S QUESTION:
${message.trim()}
`
        });
        console.timeEnd("Gemini response time");

        res.json({
            reply: response.output_text ||
                "Sorry, I couldn't generate a response. Please try again."
        });

    } catch (error) {
        console.error("Chatbot error:", error);

        if (
            error.message &&
            (error.message.includes("429") ||
             error.message.includes("RESOURCE_EXHAUSTED"))
        ) {
            return res.status(429).json({
                message: "Dia Ease AI has reached its free daily limit. Please try again later. ❤️"
            });
        }

        if (
            error.message &&
            (error.message.includes("503") ||
             error.message.includes("UNAVAILABLE"))
        ) {
            return res.status(503).json({
                message: "Dia Ease AI is temporarily busy. Please try again in a few minutes. ❤️"
            });
        }

        return res.status(500).json({
            message: "Sorry, the chatbot could not respond. Please try again."
        });
    }
});



// Save a medicine reminder

// Add medicine reminder
app.post("/api/reminders", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const { medicineName, dosage, reminderTimes, frequency } = req.body;

        if (!medicineName || !Array.isArray(reminderTimes) || reminderTimes.length === 0 || !frequency) {
            return res.status(400).json({ message: "Please fill in required fields." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        if (!user.reminders) {
            user.reminders = [];
        }

        user.reminders.push({
            id: Date.now().toString(),
            medicineName,
            dosage,
            reminderTimes,
            frequency
        });
        user.markModified("reminders");


        await user.save();

        res.json({ message: "Reminder added successfully!" });

    } catch (error) {
        console.error("Add reminder error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Load medicine reminders
app.get("/api/reminders", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json(user.reminders || []);

    } catch (error) {
        console.error("Load reminders error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Delete a medicine reminder
app.delete("/api/reminders/:id", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        const reminderId = req.params.id;
        const existingLength = (user.reminders || []).length;

        user.reminders = (user.reminders || []).filter(
            reminder => reminder.id !== reminderId
        );

        if (user.reminders.length === existingLength) {
            return res.status(404).json({ message: "Medicine reminder not found." });
        }

        await user.save();

        res.json({ message: "Medicine reminder deleted successfully!" });

    } catch (error) {
        console.error("Delete reminder error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Save a blood sugar reading

// Save a blood sugar reading
app.post("/api/sugar-records", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const { sugarLevel, readingType, readingDate, readingTime, sugarNotes } = req.body;

        if (!sugarLevel || !readingType || !readingDate || !readingTime) {
            return res.status(400).json({ message: "Please fill in all required fields." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        if (!user.sugarRecords) {
            user.sugarRecords = [];
        }

        user.sugarRecords.push({
            id: Date.now().toString(),
            sugarLevel,
            readingType,
            readingDate,
            readingTime,
            sugarNotes
        });

        await user.save();

        res.json({ message: "Blood sugar reading saved successfully!" });

    } catch (error) {
        console.error("Save sugar reading error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Load blood sugar readings
app.get("/api/sugar-records", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json(user.sugarRecords || []);

    } catch (error) {
        console.error("Load sugar readings error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Delete a blood sugar reading
app.delete("/api/sugar-records/:id", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Please log in." });
        }

        const user = await User.findOne({ id: req.session.userId });

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        const recordId = req.params.id;

        const recordExists = (user.sugarRecords || []).some(
            record => record.id === recordId
        );

        if (!recordExists) {
            return res.status(404).json({ message: "Reading not found." });
        }

        user.sugarRecords = user.sugarRecords.filter(
            record => record.id !== recordId
        );

        await user.save();

        res.json({ message: "Blood sugar reading deleted successfully!" });

    } catch (error) {
        console.error("Delete sugar reading error:", error);
        res.status(500).json({ message: "Server error." });
    }
});

// Save profile

// Save profile
app.post("/api/profile", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const user = await User.findOne({
            id: req.session.userId
        });

        if (!user) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        const { fullName, age, diabetesType, medicine, routine } = req.body;

        user.profile = {
            fullName,
            age,
            diabetesType,
            medicine,
            routine
        };

        await user.save();

        res.json({
            message: "Profile saved successfully!"
        });

    } catch (error) {
        console.error("Save profile error:", error);
        res.status(500).json({
            message: "Server error."
        });
    }
});

// Load profile
app.get("/api/profile", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const user = await User.findOne({
            id: req.session.userId
        });

        if (!user) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        res.json(user.profile || {});

    } catch (error) {
        console.error("Load profile error:", error);
        res.status(500).json({
            message: "Server error."
        });
    }
});

// Logout
app.post("/api/logout", (req, res) => {
    req.session.destroy(() => {
        res.json({
            message: "Logged out successfully."
        });
    });
});

// Save browser push subscription

// Enable browser push notifications
app.post("/api/subscribe", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const subscription = req.body;

        if (!subscription.endpoint || !subscription.keys) {
            return res.status(400).json({
                message: "Invalid subscription."
            });
        }

        const existingSubscription = await Subscription.findOne({
            userId: req.session.userId,
            "subscription.endpoint": subscription.endpoint
        });

        if (existingSubscription) {
            existingSubscription.subscription = subscription;
            await existingSubscription.save();
        } else {
            const newSubscription = new Subscription({
                userId: req.session.userId,
                subscription
            });

            await newSubscription.save();
        }

        res.json({
            message: "Notification subscription saved!"
        });

    } catch (error) {
        console.error("Subscribe error:", error);
        res.status(500).json({
            message: "Failed to save notification subscription."
        });
    }
});


// Disable browser push notifications
app.delete("/api/subscribe", async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.status(401).json({
                message: "Please log in."
            });
        }

        const endpoint = req.body.endpoint;

        if (!endpoint) {
            return res.status(400).json({
                message: "Invalid subscription."
            });
        }

        await Subscription.deleteOne({
            userId: req.session.userId,
            "subscription.endpoint": endpoint
        });

        res.json({
            message: "Notifications disabled."
        });

    } catch (error) {
        console.error("Unsubscribe error:", error);
        res.status(500).json({
            message: "Failed to disable notifications."
        });
    }
});

// Get public VAPID key

// Get public VAPID key
app.get("/api/vapid-public-key", (req, res) => {
    res.json({ publicKey: VAPID_PUBLIC_KEY });
});


// Check medicine reminders using India time
function getIndiaDateTime() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date());

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return {
        date: `${values.year}-${values.month}-${values.day}`,
        time: `${values.hour}:${values.minute}`
    };
}

// Check medicine alarms every 15 seconds

let alarmCheckRunning = false;

async function checkMedicineAlarms() {
    if (alarmCheckRunning) return;

    alarmCheckRunning = true;

    try {
        const { date, time } = getIndiaDateTime();

        const users = await User.find({});
        const subscriptions = await Subscription.find({});

        for (const user of users) {
            const reminders = user.reminders || [];

            for (const reminder of reminders) {

                if (!Array.isArray(reminder.reminderTimes)) continue;
                if (!reminder.reminderTimes.includes(time)) continue;

                const alarmKey =
                    `${date}-${time}-${user.id}-${reminder.id}`;

                // Check whether Dia Ease website is active
                const lastActivity =
                    activeWebsiteUsers.get(String(user.id)) || 0;

                const websiteIsActive =
                    Date.now() - lastActivity < 30000;

                // 1. Windows sound when website is closed
                if (
                    !websiteIsActive &&
                    !sentWindowsAlarms.has(alarmKey)
                ) {
                    playWindowsAlarm(reminder, time);
                    sentWindowsAlarms.add(alarmKey);

                    console.log(
                        `Windows alarm started: ${reminder.medicineName}`
                    );
                }

                // 2. Email when website is closed
                if (
                    !websiteIsActive &&
                    user.email &&
                    !sentEmailAlarms.has(alarmKey)
                ) {
                    try {
                        await mailTransporter.sendMail({
                            from: process.env.GMAIL_USER,
                            to: user.email,
                            subject: "Dia Ease - Medicine Reminder",
                            text: `Hello ${user.fullName || "User"},

It's time to take your medicine.

Medicine: ${reminder.medicineName}
Dosage: ${reminder.dosage}
Scheduled time: ${time}

Please follow your prescribed instructions.

Regards,
Dia Ease Team`
                        });

                        sentEmailAlarms.add(alarmKey);

                        console.log(
                            `Medicine reminder email sent to ${user.email}`
                        );

                    } catch (error) {
                        console.error(
                            "Medicine reminder email error:",
                            error.message
                        );
                    }
                }

                // 3. Browser push notifications
                if (sentAlarms.has(alarmKey)) continue;

                const userSubscriptions = subscriptions.filter(
                    item => item.userId === user.id
                );

                let notificationSent = false;

                for (const item of userSubscriptions) {
                    try {
                        await webpush.sendNotification(
                            item.subscription,
                            JSON.stringify({
                                title: "Dia Ease Medicine Reminder",
                                body: `It's time to take ${reminder.medicineName}.`
                            })
                        );

                        notificationSent = true;

                        console.log(
                            `Medicine notification sent: ${reminder.medicineName}`
                        );

                    } catch (error) {
                        console.error("Push notification error:", error);

                        if (
                            error.statusCode === 410 ||
                            error.statusCode === 404
                        ) {
                            await Subscription.deleteOne({
                                _id: item._id
                            });

                            console.log("Expired subscription removed.");
                        }
                    }
                }

                if (notificationSent) {
                    sentAlarms.add(alarmKey);
                }
            }
        }

    } catch (error) {
        console.error("Alarm scheduler error:", error);

    } finally {
        alarmCheckRunning = false;
    }
}


// Start server only after MongoDB connects

async function startServer() {
    try {
        // Connect to MongoDB first
        await connectDB();

        // Start Dia Ease server
        app.listen(PORT, () => {
            console.log(
                `Dia Ease server running at http://localhost:${PORT}`
            );

            console.log("Medicine reminder scheduler started.");

            // Check reminders every 15 seconds
            setInterval(() => {
                checkMedicineAlarms().catch(error => {
                    console.error("Alarm scheduler error:", error);
                });
            }, 15000);

            // Check reminders immediately when server starts
            checkMedicineAlarms().catch(error => {
                console.error("Alarm scheduler error:", error);
            });
        });

    } catch (error) {
        console.error("Server startup failed:", error);
    }
}

startServer();
