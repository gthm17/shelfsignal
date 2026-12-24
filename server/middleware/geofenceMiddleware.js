const Settings = require("../models/Settings");
const calculateDistance = require("../utils/calculateDistance");

const geofenceMiddleware = async (req, res, next) => {
  const { latitude, longitude } = req.body;

  if (
    !(latitude >= -90 && latitude <= 90) ||
    !(longitude >= -180 && longitude <= 180) ||
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return res.status(400).json({ message: "Invalid Coordinates" });
  }
  try {
    const settings = await Settings.findOne();
    if (!settings) {
      return res.status(404).json({ message: "No Settings Configured" });
    }
    const distance = calculateDistance(
      req.body.latitude,
      req.body.longitude,
      settings.latitude,
      settings.longitude,
    );

    if (distance <= settings.radius) {
      next();
    } else {
      return res
        .status(403)
        .json({ message: "You are outside the permitted geofence radius" });
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = geofenceMiddleware;
