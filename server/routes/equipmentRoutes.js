const express = require("express");
const router = express.Router();

const Equipment = require("../models/Equipment");
const mongoose = require("mongoose");

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const geofenceMiddleware = require("../middleware/geofenceMiddleware");

const allowedFields = ["name", "category", "description", "totalUnits"];

// Format equipment response based on user role
const formatEquipment = (equipment, isAdmin) => {
  if (isAdmin) {
    return equipment;
  }

  return {
    _id: equipment._id,
    name: equipment.name,
    category: equipment.category,
    description: equipment.description,
    availableUnits: equipment.totalUnits - equipment.borrowedUnits,
  };
};

// List all equipment
router.get("/", authMiddleware, async (req, res) => {
  try {
    const equipment = await Equipment.find();

    return res
      .status(200)
      .json(
        equipment.map((item) =>
          formatEquipment(item, req.user.role === "admin"),
        ),
      );
  } catch (err) {
    console.error("List equipment error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Create equipment (Admin only)
router.post("/", authMiddleware, adminMiddleware, async (req, res) => {
  const body = req.body || {};

  const validName = typeof body.name === "string" && body.name.trim() !== "";

  const validQuant = Number.isInteger(body.totalUnits) && body.totalUnits > 0;

  const validCategory =
    typeof body.category === "string" && body.category.trim() !== "";

  const validDesc =
    body.description === undefined || typeof body.description === "string";

  if (!validName || !validQuant || !validCategory || !validDesc) {
    return res.status(400).json({
      message: "Invalid equipment data",
    });
  }

  try {
    const newEquipment = {
      name: body.name.trim(),
      category: body.category.trim(),
      description:
        body.description === undefined ? "" : body.description.trim(),
      totalUnits: body.totalUnits,
      borrowedUnits: 0,
    };

    const equipment = await Equipment.create(newEquipment);

    return res.status(201).json({
      message: "Equipment added successfully",
      equipment_added: equipment,
    });
  } catch (err) {
    console.error("Create equipment error:", err);

    if (err.name === "ValidationError") {
      return res.status(400).json({
        message: "Invalid equipment data",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Get equipment by ID
router.get("/:id", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        message: "Invalid Equipment ID",
      });
    }

    const selectedEquipment = await Equipment.findById(req.params.id);

    if (!selectedEquipment) {
      return res.status(404).json({
        message: "Requested Equipment Cannot Be Found",
      });
    }

    return res
      .status(200)
      .json(formatEquipment(selectedEquipment, req.user.role === "admin"));
  } catch (err) {
    console.error("Get equipment error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Scan equipment QR code
router.post("/scan", authMiddleware, geofenceMiddleware, async (req, res) => {
  try {
    const { equipmentId } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(equipmentId)) {
      return res.status(400).json({
        message: "Invalid Equipment ID",
      });
    }

    const equipment = await Equipment.findById(equipmentId);

    if (!equipment) {
      return res.status(404).json({
        message: "Equipment Not Found",
      });
    }

    return res.status(200).json({
      message: "Equipment found",
      equipment: {
        id: equipment._id,
        name: equipment.name,
        category: equipment.category,
        description: equipment.description,
        availableUnits: equipment.totalUnits - equipment.borrowedUnits,
      },
    });
  } catch (err) {
    console.error("Scan equipment error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Update equipment (Admin only)
router.put("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  const body = req.body || {};

  const fields = Object.keys(body);

  if (
    fields.length === 0 ||
    fields.some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({
      message: "Invalid Request",
    });
  }

  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        message: "Invalid Equipment ID",
      });
    }

    const selectedEquipment = await Equipment.findById(req.params.id);

    if (!selectedEquipment) {
      return res.status(404).json({
        message: "Equipment not found",
      });
    }

    const validName =
      body.name === undefined ||
      (typeof body.name === "string" && body.name.trim() !== "");

    const validQuant =
      body.totalUnits === undefined ||
      (Number.isInteger(body.totalUnits) &&
        body.totalUnits >= selectedEquipment.borrowedUnits &&
        body.totalUnits > 0);

    const validCategory =
      body.category === undefined ||
      (typeof body.category === "string" && body.category.trim() !== "");

    const validDesc =
      body.description === undefined || typeof body.description === "string";

    if (!validName || !validQuant || !validCategory || !validDesc) {
      return res.status(400).json({
        message: "Invalid equipment data",
      });
    }

    if (body.name !== undefined) {
      selectedEquipment.name = body.name.trim();
    }

    if (body.category !== undefined) {
      selectedEquipment.category = body.category.trim();
    }

    if (body.description !== undefined) {
      selectedEquipment.description = body.description.trim();
    }

    if (body.totalUnits !== undefined) {
      selectedEquipment.totalUnits = body.totalUnits;
    }

    await selectedEquipment.save();

    return res.status(200).json({
      message: "Equipment updated successfully",
      newItem: selectedEquipment,
    });
  } catch (err) {
    console.error("Update equipment error:", err);

    if (err.name === "ValidationError") {
      return res.status(400).json({
        message: "Invalid equipment data",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Delete equipment (Admin only)
router.delete("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        message: "Invalid Equipment ID",
      });
    }

    const selectedEquipment = await Equipment.findById(req.params.id);

    if (!selectedEquipment) {
      return res.status(404).json({
        message: "Equipment not found",
      });
    }

    if (selectedEquipment.borrowedUnits > 0) {
      return res.status(400).json({
        message: "Cannot delete equipment with borrowed units",
      });
    }

    await selectedEquipment.deleteOne();

    return res.status(200).json({
      message: "Equipment deleted successfully",
      deletedEquipment: selectedEquipment,
    });
  } catch (err) {
    console.error("Delete equipment error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

module.exports = router;
