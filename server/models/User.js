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
      validate: {
        validator: function (value) {
          return !value || value.length >= 8;
        },
        message: "Password must contain at least 8 characters.",
      },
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

    otpAttempts: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
      validate: Number.isInteger,
    },

    otpBlocked: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

// Password hashing
userSchema.pre("save", async function () {
  if (this.isModified("password") && this.password) {
    this.password = await bcrypt.hash(this.password, 12);
  }
});

// OTP generation and hashing
userSchema.methods.generateOtpAndStore = async function () {
  const otp = String(crypto.randomInt(100000, 1000000));

  this.emailOtp = await bcrypt.hash(otp, 12);
  this.otpExpires = new Date(Date.now() + 5 * 60 * 1000);

  this.otpAttempts = 0;
  this.otpBlocked = false;

  return otp;
};

const User = mongoose.model("User", userSchema);

module.exports = User;
