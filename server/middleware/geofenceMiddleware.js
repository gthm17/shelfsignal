const Settings = require("../models/Settings");
const calculateDistance = require("../utils/calculateDistance");

const geofenceMiddleware = async (req, res, next) => {
  const body = req.body;

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({
      message: "Invalid Request Body",
    });
  }

  const { latitude, longitude } = body;

  const validCoordinates =
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  if (!validCoordinates) {
    return res.status(400).json({
      message: "Invalid Coordinates",
    });
  }

  try {
    const settings = await Settings.findOne();

    if (!settings) {
      return res.status(404).json({
        message: "No Settings Configured",
      });
    }

    const distance = calculateDistance(
      latitude,
      longitude,
      settings.latitude,
      settings.longitude,
    );

    if (distance > settings.radius) {
      return res.status(403).json({
        message: "You are outside the permitted geofence radius",
      });
    }

    return next();
  } catch (err) {
    console.error("Geofence validation failed:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

module.exports = geofenceMiddleware;
