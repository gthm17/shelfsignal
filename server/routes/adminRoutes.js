const express = require("express");
const router = express.Router();

const Equipment = require("../models/Equipment");
const Borrowings = require("../models/Borrowings");

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

router.get("/dashboard", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const equipmentStats = await Equipment.aggregate([
      {
        $group: {
          _id: null,
          totalTypes: { $sum: 1 },
          totalUnits: { $sum: "$totalUnits" },
          borrowedUnits: { $sum: "$borrowedUnits" },
        },
      },
    ]);

    const now = new Date();

    const activeBorrowings = await Borrowings.countDocuments({
      status: "Borrowed",
    });

    const overdueBorrowings = await Borrowings.countDocuments({
      status: "Borrowed",
      dueAt: { $lt: now },
    });

    const pendingExtensions = await Borrowings.countDocuments({
      status: "Borrowed",
      "extension.status": "Requested",
    });

    const stats = equipmentStats[0] || {
      totalTypes: 0,
      totalUnits: 0,
      borrowedUnits: 0,
    };

    return res.status(200).json({
      equipment: {
        totalTypes: stats.totalTypes,
        totalUnits: stats.totalUnits,
        borrowedUnits: stats.borrowedUnits,
        availableUnits: stats.totalUnits - stats.borrowedUnits,
      },
      borrowings: {
        active: activeBorrowings,
        overdue: overdueBorrowings,
        pendingExtensions,
      },
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

module.exports = router;
