const express = require("express");
const router = express.Router();
const Borrowings = require("../models/Borrowings");
const Equipment = require("../models/Equipment");
const Settings = require("../models/Settings");
const User = require("../models/User");
const authMiddleware = require("../middleware/authMiddleware");
const mongoose = require("mongoose");
router.post("/", authMiddleware, async (req, res) => {
  if (!req.body) {
    return res.status(400).json({ message: "Invalid Input" });
  }
  const validID = mongoose.Types.ObjectId.isValid(req.body.equipmentId);
  const validQuant =
    Number.isInteger(req.body.quantity) && req.body.quantity > 0;

  if (!validID || !validQuant) {
    return res.status(400).json({ message: "Invalid Input" });
  }

  try {
    const equipment = await Equipment.findById(req.body.equipmentId);
    if (!equipment) {
      return res.status(404).json({ message: "Equipment Not Found" });
    }

    const availableUnits = equipment.totalUnits - equipment.borrowedUnits;
    if (availableUnits < req.body.quantity) {
      return res.status(400).json({ message: "Not Enough Items in Stock" });
    }

    const dbUser = await User.findById(req.user.userId);

    if (!dbUser) {
      return res.status(404).json({
        message: "User Not Found",
      });
    }

    if (!dbUser.isEmailVerified) {
      return res.status(403).json({
        message: "Email Verification Required",
      });
    }

    const borrowingHistory = await Borrowings.findOne({
      user: req.user.userId,
      status: "Borrowed",
      dueAt: { $lt: new Date() },
    });

    if (borrowingHistory) {
      return res.status(403).json({
        message:
          "You have an overdue borrowing. Return it before borrowing again.",
      });
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
