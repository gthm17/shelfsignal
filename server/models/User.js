const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const crypto = require("crypto");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      unique: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: false,
    },
    role: {
      type: String,
      required: true,
      enum: ["user", "admin"],
      default: "user",
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    authProvider: {
      type: String,
      enum: ["local", "google"],
      default: "local",
    },
    emailOtp: {
      type: String,
    },
    otpExpires: {
      type: Date,
    },
    lastOtpSentAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

userSchema.pre("save", async function () {
  if (this.isModified("password") && this.password)
    this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.generateOtpAndStore = async function () {
  const otp = String(crypto.randomInt(100000, 1000000));
  this.emailOtp = await bcrypt.hash(otp, 10);
  this.otpExpires = new Date(Date.now() + 5 * 60 * 1000);

  return otp;
};
const User = mongoose.model("User", userSchema);

module.exports = User;
