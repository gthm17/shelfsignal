const mongoose = require("mongoose");

const extensionSchema = new mongoose.Schema({
  requestedAt: {
    type: Date,
  },
  status: {
    type: String,
    enum: ["Requested", "Approved", "Rejected"],
  },
  extendedDueAt: {
    type: Date,
  },

  reviewedAt: {
    type: Date,
  },
});

const borrowingsSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Equipment",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: (val) => Number.isInteger(val),
    },
    borrowedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    dueAt: {
      type: Date,
      required: true,
    },
    returnedAt: {
      type: Date,
    },

    status: {
      type: String,
      required: true,
      enum: ["Borrowed", "Returned"],
    },

    extension: extensionSchema,
    overdueReminderSentAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

const Borrowings = mongoose.model("Borrowings", borrowingsSchema);

module.exports = Borrowings;
