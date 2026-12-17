
require("dotenv").config();

const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");

const connectDB = require("./database");
const User = require("./User");
const Subscription = require("./Subscription");

async function migrateData() {
    try {
        await connectDB();

        const users = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, "data", "users.json"),
                "utf8"
            )
        );

        const subscriptions = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, "data", "subscriptions.json"),
                "utf8"
            )
        );

        await User.bulkWrite(
            users.map(user => ({
                replaceOne: {
                    filter: { id: user.id },
                    replacement: user,
                    upsert: true
                }
            }))
        );

        await Subscription.bulkWrite(
            subscriptions.map(item => ({
                replaceOne: {
                    filter: {
                        "subscription.endpoint": item.subscription.endpoint
                    },
                    replacement: item,
                    upsert: true
                }
            }))
        );

        console.log("Users migrated:", users.length);
        console.log("Subscriptions migrated:", subscriptions.length);
        console.log("Migration completed successfully!");

    } catch (error) {
        console.error("Migration failed:", error.message);
    } finally {
        await mongoose.disconnect();
    }
}

migrateData();
