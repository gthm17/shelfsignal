const express = require("express");
const router = express.Router();
const Settings = require("../models/Settings");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

router.get("/", authMiddleware, async (req, res) => {
  try {
    const setting = await Settings.findOne();
    if (!setting) {
      return res
        .status(404)
        .json({ message: "Geofence settings not configured" });
    }
    return res.json(setting);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.put("/", authMiddleware, adminMiddleware, async (req, res) => {
  const validLat =
    req.body.latitude !== undefined &&
    typeof req.body.latitude === "number" &&
    req.body.latitude <= 90 &&
    req.body.latitude >= -90;

  const validLng =
    req.body.longitude !== undefined &&
    typeof req.body.longitude === "number" &&
    req.body.longitude <= 180 &&
    req.body.longitude >= -180;

  if (validLat && validLng) {
    try {
      const setting = await Settings.findOneAndUpdate(
        {},
        {
          latitude: req.body.latitude,
          longitude: req.body.longitude,
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
        },
      );
      return res.status(200).json(setting);
    } catch (err) {
      console.error(err);

      if (err.name === "ValidationError" || err.name === "CastError") {
        return res.status(400).json({
          message: "Invalid data provided",
          error: err.message,
        });
      }

      return res.status(500).json({
        message: "Internal Server Error",
      });
    }
  } else {
    return res.status(400).json({ message: "Invalid Request" });
  }
});

module.exports = router;
