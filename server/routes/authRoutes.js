const express = require("express");
const router = express.Router();

const User = require("../models/User");
const sendEmail = require("../utils/sendEmail");
const bcrypt = require("bcrypt");
const { rateLimit } = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const isValidEmail = (email) => {
  return (
    typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  );
};

// Rate limiters

// Maximum 5 OTP-related requests per IP per hour.
// Shared between registration and resend routes.
const otpRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many OTP requests. Try again later.",
  },
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many verification attempts. Try again later.",
  },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many login attempts. Try again later.",
  },
});

const googleLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many Google login attempts. Try again later.",
  },
});

// Account-level cooldown: 60 seconds.
const isOtpCooldownActive = (user) => {
  return (
    user.lastOtpSentAt && Date.now() - user.lastOtpSentAt.getTime() < 60 * 1000
  );
};

// Helper: generate and email OTP.
const sendVerificationOtp = async (user) => {
  const previousOtp = user.emailOtp;
  const previousExpiry = user.otpExpires;
  const previousAttempts = user.otpAttempts;
  const previousBlocked = user.otpBlocked;

  const otp = await user.generateOtpAndStore();

  try {
    await sendEmail(
      user.email,
      "Verify Your Shelf Signal Account",
      `Verify using the OTP: ${otp}`,
    );

    user.lastOtpSentAt = new Date();
    await user.save();

    return true;
  } catch (error) {
    // Restore the previous OTP if email delivery fails.
    user.emailOtp = previousOtp;
    user.otpExpires = previousExpiry;
    user.otpAttempts = previousAttempts;
    user.otpBlocked = previousBlocked;

    await user.save();

    throw error;
  }
};

// REGISTER
router.post("/register", otpRequestLimiter, async (req, res) => {
  const { name, email, password } = req.body || {};

  const validName = typeof name === "string" && name.trim() !== "";

  const validMail = isValidEmail(email);
  const validPass =
    typeof password === "string" &&
    password.trim() !== "" &&
    password.length >= 8;

  if (!validName || !validMail || !validPass) {
    return res.status(400).json({
      message: "Invalid Request",
    });
  }

  const newUser = {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password,
  };

  try {
    const existingUser = await User.findOne({
      email: newUser.email,
    });

    // NEW USER
    if (!existingUser) {
      const user = await User.create(newUser);

      try {
        await sendVerificationOtp(user);
      } catch (emailError) {
        console.error("Email delivery failed:", emailError);

        user.emailOtp = undefined;
        user.otpExpires = undefined;
        await user.save();

        return res.status(503).json({
          message: "Unable to send verification email. Please try again.",
        });
      }

      return res.status(201).json({
        message: `Registration successful. Verify your email using the OTP sent to ${user.email}.`,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
        },
      });
    }

    // EXISTING VERIFIED USER
    if (existingUser.isEmailVerified) {
      return res.status(409).json({
        message: "Email already registered",
      });
    }

    // EXISTING UNVERIFIED USER
    if (isOtpCooldownActive(existingUser)) {
      return res.status(429).json({
        message: "Please wait 60 seconds before requesting another OTP.",
      });
    }

    try {
      await sendVerificationOtp(existingUser);
    } catch (emailError) {
      console.error("Email delivery failed:", emailError);

      return res.status(503).json({
        message: "Unable to send verification email. Please try again.",
      });
    }

    return res.status(200).json({
      message: `A new OTP has been sent to ${existingUser.email}.`,
      user: {
        id: existingUser._id,
        name: existingUser.name,
        email: existingUser.email,
      },
    });
  } catch (err) {
    console.error(err);

    if (err.code === 11000) {
      return res.status(409).json({
        message: "Email already registered",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// VERIFY EMAIL
router.post("/verify", otpVerifyLimiter, async (req, res) => {
  const { email, otp } = req.body || {};

  if (typeof email !== "string" || email.trim() === "") {
    return res.status(400).json({
      message: "Invalid email",
    });
  }

  const normEmail = email.trim().toLowerCase();

  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({
      message: "Invalid OTP",
    });
  }

  try {
    const user = await User.findOne({
      email: normEmail,
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.isEmailVerified) {
      return res.status(200).json({
        message: "Email already verified",
      });
    }

    if (!user.emailOtp || !user.otpExpires) {
      return res.status(400).json({
        message: "OTP not found",
      });
    }

    if (user.otpExpires <= new Date()) {
      return res.status(400).json({
        message: "OTP expired",
      });
    }

    // Check whether OTP is blocked.
    if (user.otpBlocked || user.otpAttempts >= 5) {
      return res.status(429).json({
        message: "Maximum OTP attempts exceeded. Request a new OTP.",
      });
    }

    const validOtp = await bcrypt.compare(otp, user.emailOtp);

    // Handle incorrect OTP.
    if (!validOtp) {
      const updatedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          emailOtp: user.emailOtp,
          otpExpires: { $gt: new Date() },
          otpBlocked: { $ne: true },
          otpAttempts: { $lt: 5 },
        },
        [
          {
            $set: {
              otpAttempts: {
                $add: [{ $ifNull: ["$otpAttempts", 0] }, 1],
              },
            },
          },
          {
            $set: {
              otpBlocked: {
                $gte: ["$otpAttempts", 5],
              },
            },
          },
        ],
        { new: true },
      );

      if (!updatedUser) {
        return res.status(409).json({
          message: "OTP state changed. Request a new OTP if necessary.",
        });
      }

      return res.status(400).json({
        message: updatedUser.otpBlocked
          ? "Maximum OTP attempts exceeded. Request a new OTP."
          : "Wrong OTP",
        remainingAttempts: Math.max(0, 5 - updatedUser.otpAttempts),
      });
    }

    // Successful verification.
    user.isEmailVerified = true;
    user.emailOtp = undefined;
    user.otpExpires = undefined;
    user.otpAttempts = 0;
    user.otpBlocked = false;

    await user.save();

    const token = jwt.sign(
      {
        userId: user._id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN },
    );

    return res.status(200).json({
      message: "Login Successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("OTP verification error:", err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// RESEND OTP
router.post("/resend-otp", otpRequestLimiter, async (req, res) => {
  const { email } = req.body || {};

  if (typeof email !== "string" || email.trim() === "") {
    return res.status(400).json({
      message: "Invalid email",
    });
  }

  const normEmail = email.trim().toLowerCase();

  try {
    const user = await User.findOne({
      email: normEmail,
    });

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.isEmailVerified) {
      return res.status(200).json({
        message: "Email already verified",
      });
    }

    if (isOtpCooldownActive(user)) {
      return res.status(429).json({
        message: "Please wait 60 seconds before requesting another OTP.",
      });
    }

    try {
      await sendVerificationOtp(user);
    } catch (emailError) {
      console.error("Email delivery failed:", emailError);

      return res.status(503).json({
        message: "Unable to send verification email. Please try again.",
      });
    }

    return res.status(200).json({
      message: "A new OTP has been sent to your email.",
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// LOGIN
router.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = req.body || {};

  const validMail = isValidEmail(email);

  const validPass = typeof password === "string" && password.trim() !== "";

  if (!validPass || !validMail) {
    return res.status(400).json({
      message: "Invalid Request",
    });
  }

  const normEmail = email.trim().toLowerCase();

  try {
    const user = await User.findOne({
      email: normEmail,
    });

    if (!user) {
      return res.status(401).json({
        message: "Invalid Email or Password",
      });
    }

    if (!user.isEmailVerified) {
      return res.status(403).json({
        message: "Please Verify Your Email before Logging in",
      });
    }

    if (!user.password) {
      return res.status(401).json({
        message: "You may have logged in using other login methods.",
      });
    }

    const authenticated = await bcrypt.compare(password, user.password);

    if (authenticated) {
      const token = jwt.sign(
        {
          userId: user._id,
          role: user.role,
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN },
      );

      return res.status(200).json({
        message: "Login Successful",
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      });
    }

    return res.status(401).json({
      message: "Invalid Email or Password",
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// GOOGLE LOGIN
router.post("/google", googleLoginLimiter, async (req, res) => {
  const { credential } = req.body || {};

  if (
    typeof credential !== "string" ||
    credential === "" ||
    !credential.trim()
  ) {
    return res.status(400).json({
      message: "Invalid Request",
    });
  }

  try {
    let payload;

    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });

      payload = ticket.getPayload();
    } catch (err) {
      console.error(err);

      return res.status(401).json({
        message: "Authentication Failed",
      });
    }

    if (
      !payload ||
      !payload.email ||
      !payload.email.trim() ||
      !payload.sub ||
      !payload.sub.trim() ||
      payload.email_verified !== true ||
      !payload.name ||
      !payload.name.trim()
    ) {
      return res.status(401).json({
        message: "Authentication Failed",
      });
    }

    const user = await User.findOne({
      googleId: payload.sub,
    });

    if (!user) {
      const normEmail = payload.email.trim().toLowerCase();

      const userWithEmail = await User.findOne({
        email: normEmail,
      });

      if (!userWithEmail) {
        // Register new Google user.
        const newUser = {
          name: payload.name.trim(),
          email: normEmail,
          googleId: payload.sub,
          authProvider: "google",
          isEmailVerified: true,
          role: "user",
        };

        const newGoogleUser = await User.create(newUser);

        // Login.
        const token = jwt.sign(
          {
            userId: newGoogleUser._id,
            role: newGoogleUser.role,
          },
          process.env.JWT_SECRET,
          { expiresIn: process.env.JWT_EXPIRES_IN },
        );

        return res.status(200).json({
          message: "Login Successful",
          token,
          user: {
            id: newGoogleUser._id,
            name: newGoogleUser.name,
            email: newGoogleUser.email,
            role: newGoogleUser.role,
          },
        });
      }

      return res.status(409).json({
        message: "Account Already Exists, login using Email and Password",
      });
    }

    const token = jwt.sign(
      {
        userId: user._id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN },
    );

    return res.status(200).json({
      message: "Login Successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error(err);

    if (err.code === 11000) {
      return res.status(409).json({
        message:
          "An account with this email already exists. Please use your existing login method.",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

module.exports = router;
