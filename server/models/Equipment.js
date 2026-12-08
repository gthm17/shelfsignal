const mongoose = require("mongoose");

const equipmentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    totalUnits: {
      type: Number,
      required: true,
      min: 1,
    },
    borrowedUnits: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true },
);

const Equipment = mongoose.model("Equipment", equipmentSchema);

module.exports = Equipment;
