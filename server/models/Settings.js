const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema(
  {
    latitude: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isFinite(val) && val >= -90 && val <= 90,
        message: "Latitude must be between -90 and 90.",
      },
    },

    longitude: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isFinite(val) && val >= -180 && val <= 180,
        message: "Longitude must be between -180 and 180.",
      },
    },

    radius: {
      type: Number,
      default: 150,
      required: true,
      min: 1,
      validate: {
        validator: Number.isFinite,
        message: "Radius must be a finite number.",
      },
    },
  },
  {
    timestamps: true,
  },
);

const Settings = mongoose.model("Settings", settingsSchema);

module.exports = Settings;
