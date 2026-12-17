
const mongoose = require("mongoose");

const subscriptionSchema = new mongoose.Schema({
    userId: {
        type: String,
        required: true
    },
    subscription: {
        type: mongoose.Schema.Types.Mixed,
        required: true
    }
}, {
    collection: "subscriptions"
});

module.exports = mongoose.model("Subscription", subscriptionSchema);
