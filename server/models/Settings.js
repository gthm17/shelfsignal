const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema({
  latitude: {
    type: Number,
    validate: (val) => val >= -90 && val <= 90,
    required: true,
  },
  longitude: {
    type: Number,
    validate: (val) => val >= -180 && val <= 180,
    required: true,
  },
  radius: {
    type: Number,
    default: 150,
    required: true,
  },
});

const Settings = mongoose.model("Settings", settingsSchema);
module.exports = Settings;
