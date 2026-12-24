const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");

const Borrowings = require("../models/Borrowings");
const Equipment = require("../models/Equipment");
const User = require("../models/User");

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const geofenceMiddleware = require("../middleware/geofenceMiddleware");

const {
  notifyBorrowingSuccess,
  notifyExtensionRequested,
  notifyExtensionApproved,
  notifyExtensionRejected,
} = require("../services/notificationService");

const isValidObjectId = (id) => {
  return typeof id === "string" && mongoose.Types.ObjectId.isValid(id);
};

// BORROW EQUIPMENT
router.post("/", authMiddleware, geofenceMiddleware, async (req, res) => {
  const { equipmentId, quantity } = req.body || {};

  if (
    !isValidObjectId(equipmentId) ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  ) {
    return res.status(400).json({
      message: "Invalid Input",
    });
  }

  let borrowSession;

  try {
    borrowSession = await mongoose.startSession();
    borrowSession.startTransaction();

    const dbEquipment =
      await Equipment.findById(equipmentId).session(borrowSession);

    if (!dbEquipment) {
      await borrowSession.abortTransaction();

      return res.status(404).json({
        message: "Equipment Not Found",
      });
    }

    const dbUser = await User.findById(req.user.userId).session(borrowSession);

    if (!dbUser) {
      await borrowSession.abortTransaction();

      return res.status(404).json({
        message: "User Not Found",
      });
    }

    if (!dbUser.isEmailVerified) {
      await borrowSession.abortTransaction();

      return res.status(403).json({
        message: "Email Verification Required",
      });
    }

    const now = new Date();

    const overdueBorrowing = await Borrowings.findOne({
      user: req.user.userId,
      status: "Borrowed",
      dueAt: { $lt: now },
    }).session(borrowSession);

    if (overdueBorrowing) {
      await borrowSession.abortTransaction();

      return res.status(403).json({
        message:
          "You have an overdue borrowing. Return it before borrowing again.",
      });
    }

    // Atomically check stock and reserve the requested quantity.
    const updatedEquipment = await Equipment.findOneAndUpdate(
      {
        _id: equipmentId,
        $expr: {
          $gte: [{ $subtract: ["$totalUnits", "$borrowedUnits"] }, quantity],
        },
      },
      {
        $inc: {
          borrowedUnits: quantity,
        },
      },
      {
        new: true,
        session: borrowSession,
      },
    );

    if (!updatedEquipment) {
      await borrowSession.abortTransaction();

      return res.status(400).json({
        message: "Not Enough Items in Stock",
      });
    }

    const borrowedAt = new Date();
    const dueAt = new Date(borrowedAt.getTime() + 24 * 60 * 60 * 1000);

    const borrowObj = await Borrowings.create(
      [
        {
          user: dbUser._id,
          equipment: dbEquipment._id,
          quantity,
          borrowedAt,
          dueAt,
          status: "Borrowed",
        },
      ],
      {
        session: borrowSession,
      },
    );

    await borrowSession.commitTransaction();

    // Notification failure must not undo a successful borrowing.
    try {
      await notifyBorrowingSuccess(dbUser, borrowObj[0], updatedEquipment);
    } catch (emailError) {
      console.error("Borrowing notification failed:", emailError);
    }

    return res.status(201).json({
      message: `You can now take the Equipment. Don't Forget to return it before ${dueAt.toLocaleString(
        "en-IN",
        {
          timeZone: "Asia/Kolkata",
        },
      )}`,
      borrowing: borrowObj[0],
    });
  } catch (err) {
    if (borrowSession?.inTransaction()) {
      await borrowSession.abortTransaction();
    }

    console.error("Borrowing failed:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  } finally {
    if (borrowSession) {
      await borrowSession.endSession();
    }
  }
});

// GET CURRENT USER'S BORROWING HISTORY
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
    console.error("Fetching user borrowings failed:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// RETURN EQUIPMENT (ADMIN ONLY)
router.patch(
  "/:id/return",
  authMiddleware,
  adminMiddleware,
  geofenceMiddleware,
  async (req, res) => {
    const { id } = req.params;
    let returnSession;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid Borrowing ID",
      });
    }

    try {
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

      // Conditional update prevents two Admins from returning
      // the same borrowing simultaneously.
      const returnedBorrowing = await Borrowings.findOneAndUpdate(
        {
          _id: id,
          status: "Borrowed",
        },
        {
          $set: {
            status: "Returned",
            returnedAt: new Date(),
          },
        },
        {
          new: true,
          session: returnSession,
        },
      );

      if (!returnedBorrowing) {
        await returnSession.abortTransaction();

        return res.status(409).json({
          message: "This borrowing has already been processed.",
        });
      }

      const updatedEquipment = await Equipment.findOneAndUpdate(
        {
          _id: borrowing.equipment,
          borrowedUnits: { $gte: borrowing.quantity },
        },
        {
          $inc: {
            borrowedUnits: -borrowing.quantity,
          },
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

      await returnSession.commitTransaction();

      return res.status(200).json({
        message: "Equipment returned successfully",
        borrowing: returnedBorrowing,
        equipment: updatedEquipment,
      });
    } catch (err) {
      if (returnSession?.inTransaction()) {
        await returnSession.abortTransaction();
      }

      console.error("Equipment return failed:", err);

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

// GET ALL BORROWINGS (ADMIN ONLY)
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
    console.error("Fetching all borrowings failed:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// REQUEST EXTENSION (USER)
router.post("/:id/extension", authMiddleware, async (req, res) => {
  const { id } = req.params;

  if (!isValidObjectId(id)) {
    return res.status(400).json({
      message: "Invalid Borrowing ID",
    });
  }

  try {
    const now = new Date();

    // Atomic update: only one request can create the extension.
    const borrowing = await Borrowings.findOneAndUpdate(
      {
        _id: id,
        user: req.user.userId,
        status: "Borrowed",
        dueAt: { $gt: now },
        extension: { $exists: false },
      },
      {
        $set: {
          extension: {
            requestedAt: now,
            status: "Requested",
          },
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!borrowing) {
      const existingBorrowing = await Borrowings.findOne({
        _id: id,
        user: req.user.userId,
      });

      if (!existingBorrowing) {
        return res.status(404).json({
          message: "Borrowing Not Found",
        });
      }

      if (existingBorrowing.status !== "Borrowed") {
        return res.status(400).json({
          message: "Cannot extend a returned borrowing",
        });
      }

      if (new Date() >= existingBorrowing.dueAt) {
        return res.status(400).json({
          message: "Extension must be requested before the due date",
        });
      }

      return res.status(409).json({
        message: "Extension request already submitted",
      });
    }

    // Notify Admin after the request is saved.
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
    console.error("Extension request failed:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// APPROVE OR REJECT EXTENSION (ADMIN ONLY)
router.patch(
  "/:id/extension",
  authMiddleware,
  adminMiddleware,
  async (req, res) => {
    const { id } = req.params;
    const { action } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid Borrowing ID",
      });
    }

    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({
        message: "Invalid Action. Use approve or reject.",
      });
    }

    try {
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

      const reviewedAt = new Date();

      const updateFields = {
        "extension.status": action === "approve" ? "Approved" : "Rejected",
        "extension.reviewedAt": reviewedAt,
      };

      if (action === "approve") {
        const extendedDueAt = new Date(
          borrowing.dueAt.getTime() + 24 * 60 * 60 * 1000,
        );

        updateFields["extension.extendedDueAt"] = extendedDueAt;
        updateFields.dueAt = extendedDueAt;
      }

      // Atomic conditional update: only a pending request can be decided.
      const updatedBorrowing = await Borrowings.findOneAndUpdate(
        {
          _id: id,
          status: "Borrowed",
          "extension.status": "Requested",
          dueAt: borrowing.dueAt,
        },
        {
          $set: updateFields,
        },
        {
          new: true,
          runValidators: true,
        },
      );

      if (!updatedBorrowing) {
        return res.status(409).json({
          message: "Extension request has already been processed.",
        });
      }

      // Notify the user after the decision is saved.
      try {
        const [user, equipment] = await Promise.all([
          User.findById(updatedBorrowing.user),
          Equipment.findById(updatedBorrowing.equipment),
        ]);

        if (user && equipment) {
          if (action === "approve") {
            await notifyExtensionApproved(user, updatedBorrowing, equipment);
          } else {
            await notifyExtensionRejected(user, updatedBorrowing, equipment);
          }
        }
      } catch (emailError) {
        console.error("Extension decision notification failed:", emailError);
      }

      return res.status(200).json({
        message: `Extension request ${
          action === "approve" ? "approved" : "rejected"
        } successfully`,
        borrowing: updatedBorrowing,
      });
    } catch (err) {
      console.error("Extension decision failed:", err);

      return res.status(500).json({
        message: "Internal Server Error",
      });
    }
  },
);

module.exports = router;
