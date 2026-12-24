const express = require("express");
const router = express.Router();
const Borrowings = require("../models/Borrowings");
const Equipment = require("../models/Equipment");
const User = require("../models/User");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const geofenceMiddleware = require("../middleware/geofenceMiddleware");
const mongoose = require("mongoose");

const {
  notifyBorrowingSuccess,
  notifyExtensionRequested,
  notifyExtensionApproved,
  notifyExtensionRejected,
} = require("../services/notificationService");

router.post("/", authMiddleware, geofenceMiddleware, async (req, res) => {
  if (!req.body) {
    return res.status(400).json({ message: "Invalid Input" });
  }
  const validID = mongoose.Types.ObjectId.isValid(req.body.equipmentId);
  const validQuant =
    Number.isInteger(req.body.quantity) && req.body.quantity > 0;

  if (!validID || !validQuant) {
    return res.status(400).json({ message: "Invalid Input" });
  }
  let borrowSession;
  try {
    borrowSession = await mongoose.startSession();
    const dbEquipment = await Equipment.findById(req.body.equipmentId);
    if (!dbEquipment) {
      return res.status(404).json({ message: "Equipment Not Found" });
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

    borrowSession.startTransaction();
    const updatedEquipment = await Equipment.findOneAndUpdate(
      {
        _id: req.body.equipmentId,
        $expr: {
          $gte: [
            {
              $subtract: ["$totalUnits", "$borrowedUnits"],
            },
            req.body.quantity,
          ],
        },
      },
      {
        $inc: { borrowedUnits: req.body.quantity },
      },
      {
        new: true,
        session: borrowSession,
      },
    );

    if (!updatedEquipment) {
      await borrowSession.abortTransaction();
      return res.status(400).json({ message: "Not Enough Items in Stock" });
    }
    const borrowedAt = new Date();
    const dueAt = new Date(borrowedAt.getTime() + 24 * 60 * 60 * 1000);

    const borrowObj = await Borrowings.create(
      [
        {
          user: dbUser._id,
          equipment: dbEquipment._id,
          quantity: req.body.quantity,
          borrowedAt,
          dueAt,
          status: "Borrowed",
        },
      ],
      { session: borrowSession },
    );
    await borrowSession.commitTransaction();
    try {
      await notifyBorrowingSuccess(dbUser, borrowObj[0], dbEquipment);
    } catch (emailError) {
      console.error("Borrowing notification failed:", emailError);
    }

    return res.status(201).json({
      message: `You can now take the Equipment. Don't Forget to return it before ${dueAt.toLocaleString()}`,
      borrowing: borrowObj[0],
    });
  } catch (err) {
    if (borrowSession?.inTransaction()) {
      await borrowSession.abortTransaction();
    }
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  } finally {
    if (borrowSession) {
      await borrowSession.endSession();
    }
  }
});

router.get("/my", authMiddleware, async (req, res) => {
  try {
    const borrowings = await Borrowings.find({
      user: req.user.userId,
    })
      .populate("equipment", "name category")
      .sort({ borrowedAt: -1 });

    return res.status(200).json({
      count: borrowings.length,
      borrowings,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

router.patch(
  "/:id/return",
  authMiddleware,
  adminMiddleware,
  geofenceMiddleware,
  async (req, res) => {
    let returnSession;

    try {
      const { id } = req.params;

      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          message: "Invalid Borrowing ID",
        });
      }

      returnSession = await mongoose.startSession();
      returnSession.startTransaction();

      const borrowing = await Borrowings.findById(id).session(returnSession);

      if (!borrowing) {
        await returnSession.abortTransaction();
        return res.status(404).json({
          message: "Borrowing Not Found",
        });
      }

      if (borrowing.status !== "Borrowed") {
        await returnSession.abortTransaction();
        return res.status(400).json({
          message: "Equipment has already been returned",
        });
      }

      const updatedEquipment = await Equipment.findOneAndUpdate(
        {
          _id: borrowing.equipment,
          borrowedUnits: { $gte: borrowing.quantity },
        },
        {
          $inc: { borrowedUnits: -borrowing.quantity },
        },
        {
          new: true,
          session: returnSession,
        },
      );

      if (!updatedEquipment) {
        await returnSession.abortTransaction();
        return res.status(400).json({
          message: "Equipment stock update failed",
        });
      }

      borrowing.status = "Returned";
      borrowing.returnedAt = new Date();

      await borrowing.save({ session: returnSession });

      await returnSession.commitTransaction();

      return res.status(200).json({
        message: "Equipment returned successfully",
        borrowing,
        equipment: updatedEquipment,
      });
    } catch (err) {
      if (returnSession?.inTransaction()) {
        await returnSession.abortTransaction();
      }

      console.error(err);

      return res.status(500).json({
        message: "Internal Server Error",
      });
    } finally {
      if (returnSession) {
        await returnSession.endSession();
      }
    }
  },
);

router.get("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const borrowings = await Borrowings.find()
      .populate("user", "name email")
      .populate("equipment", "name category")
      .sort({ borrowedAt: -1 });

    return res.status(200).json({
      count: borrowings.length,
      borrowings,
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

router.post("/:id/extension", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid Borrowing ID",
      });
    }

    const borrowing = await Borrowings.findOne({
      _id: id,
      user: req.user.userId,
    });

    if (!borrowing) {
      return res.status(404).json({
        message: "Borrowing Not Found",
      });
    }

    if (borrowing.status !== "Borrowed") {
      return res.status(400).json({
        message: "Cannot extend a returned borrowing",
      });
    }

    if (new Date() >= borrowing.dueAt) {
      return res.status(400).json({
        message: "Extension must be requested before the due date",
      });
    }

    if (borrowing.extension) {
      return res.status(400).json({
        message: "Extension request already submitted",
      });
    }

    borrowing.extension = {
      requestedAt: new Date(),
      status: "Requested",
    };

    await borrowing.save();

    try {
      const [admin, user, equipment] = await Promise.all([
        User.findOne({ role: "admin" }),
        User.findById(borrowing.user),
        Equipment.findById(borrowing.equipment),
      ]);

      if (admin && user && equipment) {
        await notifyExtensionRequested(admin, user, borrowing, equipment);
      }
    } catch (emailError) {
      console.error("Extension notification failed:", emailError);
    }

    return res.status(200).json({
      message: "Extension request submitted successfully",
      borrowing,
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

router.patch(
  "/:id/extension",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    try {
      const { id } = req.params;
      const { action } = req.body;

      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          message: "Invalid Borrowing ID",
        });
      }

      if (!["approve", "reject"].includes(action)) {
        return res.status(400).json({
          message: "Invalid Action. Use approve or reject.",
        });
      }

      const borrowing = await Borrowings.findById(id);

      if (!borrowing) {
        return res.status(404).json({
          message: "Borrowing Not Found",
        });
      }

      if (borrowing.status !== "Borrowed") {
        return res.status(400).json({
          message: "Cannot process extension for returned equipment",
        });
      }

      if (!borrowing.extension || borrowing.extension.status !== "Requested") {
        return res.status(400).json({
          message: "No pending extension request found",
        });
      }

      borrowing.extension.status =
        action === "approve" ? "Approved" : "Rejected";

      borrowing.extension.reviewedAt = new Date();

      if (action === "approve") {
        const extendedDueAt = new Date(
          borrowing.dueAt.getTime() + 24 * 60 * 60 * 1000,
        );

        borrowing.extension.extendedDueAt = extendedDueAt;
        borrowing.dueAt = extendedDueAt;
      }

      // Save decision first
      await borrowing.save();

      // Notify user
      try {
        const [user, equipment] = await Promise.all([
          User.findById(borrowing.user),
          Equipment.findById(borrowing.equipment),
        ]);

        if (user && equipment) {
          if (action === "approve") {
            await notifyExtensionApproved(user, borrowing, equipment);
          } else {
            await notifyExtensionRejected(user, borrowing, equipment);
          }
        }
      } catch (emailError) {
        console.error("Extension decision notification failed:", emailError);
      }

      return res.status(200).json({
        message: `Extension request ${action === "approve" ? "approved" : "rejected"} successfully`,
        borrowing,
      });
    } catch (err) {
      console.error(err);

      return res.status(500).json({
        message: "Internal Server Error",
      });
    }
  },
);

module.exports = router;
