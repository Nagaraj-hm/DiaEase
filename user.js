
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        unique: true
    },
    reminders: {
        type: [mongoose.Schema.Types.Mixed],
        default: []
    },
    sugarRecords: {
        type: [mongoose.Schema.Types.Mixed],
        default: []
    },
    profile: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    }
}, {
    strict: false,
    collection: "users",
    id: false
});

module.exports = mongoose.model("User", userSchema);
