const express = require("express");
const router = express.Router();

const Settings = require("../models/Settings");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

// Get geofence settings
router.get("/", authMiddleware, async (req, res) => {
  try {
    const setting = await Settings.findOne();

    if (!setting) {
      return res.status(404).json({
        message: "Geofence settings not configured",
      });
    }

    return res.status(200).json({
      latitude: setting.latitude,
      longitude: setting.longitude,
      radius: setting.radius,
    });
  } catch (err) {
    console.error("Get settings error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// Update geofence settings (Admin only)
router.put("/", authMiddleware, adminMiddleware, async (req, res) => {
  const body = req.body || {};
  const allowedFields = ["latitude", "longitude"];

  const fields = Object.keys(body);

  // Reject empty requests and unexpected fields
  if (
    fields.length !== 2 ||
    fields.some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({
      message: "Invalid Request. Provide latitude and longitude only.",
    });
  }

  const validLat =
    typeof body.latitude === "number" &&
    Number.isFinite(body.latitude) &&
    body.latitude >= -90 &&
    body.latitude <= 90;

  const validLng =
    typeof body.longitude === "number" &&
    Number.isFinite(body.longitude) &&
    body.longitude >= -180 &&
    body.longitude <= 180;

  if (!validLat || !validLng) {
    return res.status(400).json({
      message: "Invalid latitude or longitude",
    });
  }

  try {
    const setting = await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          latitude: body.latitude,
          longitude: body.longitude,
        },
        $setOnInsert: {
          radius: 150,
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );

    return res.status(200).json({
      message: "Geofence settings updated successfully",
      settings: {
        latitude: setting.latitude,
        longitude: setting.longitude,
        radius: setting.radius,
      },
    });
  } catch (err) {
    console.error("Update settings error:", err);

    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({
        message: "Invalid data provided",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

module.exports = router;
