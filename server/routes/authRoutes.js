const express = require("express");
const router = express.Router();

const User = require("../models/User");
const sendEmail = require("../utils/sendEmail");
const bcrypt = require("bcrypt");
const { rateLimit } = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
console.log("Google Client ID loaded:", !!process.env.GOOGLE_CLIENT_ID);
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

    await user.save();

    throw error;
  }
};

// REGISTER
router.post("/register", otpRequestLimiter, async (req, res) => {
  const { name, email, password } = req.body;

  const validName = typeof name === "string" && name.trim() !== "";

  const validMail =
    typeof email === "string" && email.trim() !== "" && email.includes("@");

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
router.post("/verify", async (req, res) => {
  const { email, otp } = req.body;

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

    const validOtp = await bcrypt.compare(otp, user.emailOtp);

    if (!validOtp) {
      return res.status(400).json({
        message: "Wrong OTP",
      });
    }

    user.isEmailVerified = true;
    user.emailOtp = undefined;
    user.otpExpires = undefined;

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
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// RESEND OTP
router.post("/resend-otp", otpRequestLimiter, async (req, res) => {
  const { email } = req.body;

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

//LOGIN

router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const validMail =
    typeof email === "string" && email.trim() !== "" && email.includes("@");

  const validPass = typeof password === "string" && password.trim() !== "";

  if (!validPass || !validMail) {
    return res.status(400).json({ message: "Invalid Request" });
  }

  const normEmail = email.trim().toLowerCase();

  try {
    const user = await User.findOne({ email: normEmail });
    if (!user) {
      return res.status(401).json({ message: "Invalid Email or Password" });
    }

    if (!user.isEmailVerified) {
      return res
        .status(403)
        .json({ message: "Please Verify Your Email before Logging in" });
    }

    if (!user.password) {
      return res
        .status(401)
        .json({ message: "You may have logged in using other login methods." });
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
    } else {
      return res.status(401).json({ message: "Invalid Email or Password" });
    }
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.post("/google", async (req, res) => {
  const { credential } = req.body;

  if (
    typeof credential !== "string" ||
    credential === "" ||
    !credential.trim()
  ) {
    return res.status(400).json({ message: "Invalid Request" });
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
      return res.status(401).json({ message: "Authentication Failed" });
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
      return res.status(401).json({ message: "Authentication Failed" });
    } else {
      const user = await User.findOne({ googleId: payload.sub });

      if (!user) {
        const normEmail = payload.email.trim().toLowerCase();
        try {
          let userWithEmail = await User.findOne({
            email: normEmail,
          });

          if (!userWithEmail) {
            //register
            const newUser = {
              name: payload.name,
              email: payload.email.trim().toLowerCase(),
              googleId: payload.sub,
              authProvider: "google",
              isEmailVerified: true,
              role: "user",
            };
            const user = await User.create(newUser);

            //and login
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
          } else {
            return res.status(409).json({
              message: "Account Already Exists, login using Email and Password",
            });
          }
        } catch (err) {
          console.error(err);

          return res.status(500).json({
            message: "Internal Server Error",
          });
        }
      } else {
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
    }
  } catch (err) {
    console.error(err);
    if (err.code === 11000) {
      return res.status(409).json({
        message:
          "An account with this email already exists. Please use your existing login method.",
      });
    }
    return res.status(500).json({ message: "internal server error" });
  }
});

module.exports = router;
