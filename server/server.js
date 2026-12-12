const express = require("express");

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

require("dotenv").config();

const mongoose = require("mongoose");
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected successfully"))
  .catch((error) => {
    console.error("MongoDB Connection Failed:", error);
  });

const app = express();
const port = process.env.PORT || 5000;
const Equipment = require("./models/Equipment");
app.use(express.json());
const authMiddleware = require("./middleware/authMiddleware");

app.get("/", (req, res) => {
  res.json({
    message: "ShelfSignal API is running",
  });
});

const authRoutes = require("./routes/authRoutes");
app.use("/api/auth", authRoutes);

const allowedFields = ["name", "category", "description", "totalUnits"];

//List all Equipment API

app.get("/api/equipment", async (req, res) => {
  try {
    const equipment = await Equipment.find();
    return res.json(equipment);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// Create Equipment API

app.post("/api/equipment", async (req, res) => {
  const validName =
    typeof req.body.name === "string" && req.body.name.trim() !== "";
  const validQuant =
    Number.isInteger(req.body.totalUnits) && req.body.totalUnits > 0;
  const validCategory =
    typeof req.body.category === "string" && req.body.category.trim() !== "";
  const validDesc =
    req.body.description === undefined ||
    typeof req.body.description === "string";

  if (validName && validQuant && validCategory && validDesc) {
    const newEquipment = {
      name: req.body.name.trim(),
      category: req.body.category.trim(),
      description:
        req.body.description === undefined ? "" : req.body.description.trim(),
      totalUnits: req.body.totalUnits,

      borrowedUnits: 0,
    };

    try {
      const equipment = await Equipment.create(newEquipment);
      res.status(201).json({
        message: "equipment added",
        equipment_added: equipment,
      });
    } catch (err) {
      console.error(err);

      if (err.name === "ValidationError") {
        return res.status(400).json({
          message: "Invalid equipment data",
          error: err.message,
        });
      }

      return res.status(500).json({
        message: "Internal Server Error",
      });
    }
  } else {
    res.status(400).json({ message: `Error Invalid Requests` });
  }
});

//search by equipment id

app.get("/api/equipment/:id", async (req, res) => {
  try {
    const selectedEquipment = await Equipment.findById(req.params.id);

    if (selectedEquipment) {
      return res.json(selectedEquipment);
    } else {
      return res
        .status(404)
        .json({ message: "Requested Equipment Cannot Be Found" });
    }
  } catch (err) {
    console.error(err);

    if (err.name === "CastError") {
      return res.status(400).json({ message: "Invalid Equipment ID" });
    }

    return res.status(500).json({ message: "Internal Server Error" });
  }
});

//update item

app.put("/api/equipment/:id", async (req, res) => {
  if (
    Object.keys(req.body).length === 0 ||
    Object.keys(req.body).some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({ message: "Invalid Request" });
  }

  try {
    const selectedEquipment = await Equipment.findById(req.params.id);

    if (!selectedEquipment) {
      return res.status(404).json({ message: "Equipment not found" });
    }

    const validName =
      req.body.name === undefined ||
      (typeof req.body.name === "string" && req.body.name.trim() !== "");
    const validQuant =
      req.body.totalUnits === undefined ||
      (Number.isInteger(req.body.totalUnits) &&
        req.body.totalUnits >= selectedEquipment.borrowedUnits &&
        req.body.totalUnits > 0);
    const validCategory =
      req.body.category === undefined ||
      (typeof req.body.category === "string" &&
        req.body.category.trim() !== "");
    const validDesc =
      req.body.description === undefined ||
      typeof req.body.description === "string";

    if (validName && validQuant && validCategory && validDesc) {
      if (req.body.category !== undefined)
        selectedEquipment.category = req.body.category.trim();
      if (req.body.description !== undefined)
        selectedEquipment.description = req.body.description.trim();
      if (req.body.name !== undefined)
        selectedEquipment.name = req.body.name.trim();
      if (req.body.totalUnits !== undefined)
        selectedEquipment.totalUnits = req.body.totalUnits;

      await selectedEquipment.save();
      return res.json({
        message: "Updated the item",
        newItem: selectedEquipment,
      });
    } else {
      return res.status(400).json({ message: "Invalid Request" });
    }
  } catch (err) {
    console.error(err);

    if (err.name === "CastError") {
      return res.status(400).json({ message: "Invalid Equipment ID" });
    }

    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// delete on equipment

app.delete("/api/equipment/:id", async (req, res) => {
  try {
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
    console.error(err);

    if (err.name === "CastError") {
      return res.status(400).json({
        message: "Invalid Equipment ID",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});
app.listen(port, () => {
  console.log("Server active at http://localhost:5000/api/equipment\n");
});

app.get("/api/protected", authMiddleware, (req, res) => {
  res.status(200).json({
    message: "Access granted",
    user: req.user,
  });
});
