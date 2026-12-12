const express = require("express");

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const cors = require("cors");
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

app.use(
  cors({
    origin: "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json());
const authMiddleware = require("./middleware/authMiddleware");

app.get("/", (req, res) => {
  res.json({
    message: "ShelfSignal API is running",
  });
});

const authRoutes = require("./routes/authRoutes");
app.use("/api/auth", authRoutes);
const equipmentRoutes = require("./routes/equipmentRoutes");
app.use("/api/equipment", equipmentRoutes);

app.listen(port, () => {
  console.log("Server active at http://localhost:5000/api/equipment\n");
});
