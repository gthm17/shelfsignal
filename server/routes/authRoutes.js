const express = require("express");
const router = express.Router();
const User = require("../models/User");
const sendEmail = require("../utils/sendEmail");
const bcrypt = require("bcrypt");

router.post("/register", async (req, res) => {
  const validName =
    req.body.name != undefined &&
    typeof req.body.name === "string" &&
    req.body.name.trim() !== "";

  const validMail =
    req.body.email != undefined &&
    typeof req.body.email === "string" &&
    req.body.email.trim() !== "" &&
    req.body.email.includes("@");

  const validPass =
    req.body.password != undefined &&
    typeof req.body.password === "string" &&
    req.body.password.trim() !== "" &&
    req.body.password.length >= 8;

  if (validName && validMail && validPass) {
    const newUser = {
      name: req.body.name.trim(),
      email: req.body.email.trim().toLowerCase(),
      password: req.body.password,
    };

    try {
      const existingUser = await User.findOne({ email: newUser.email });
      if (!existingUser) {
        const user = await User.create(newUser);

        const otp = await user.generateOtpAndStore();
        await user.save();
        await sendEmail(
          user.email,
          "Verify Your Shelf Signal Account",
          `Verify using the OTP: ${otp}`,
        );

        res.status(201).json({
          message: `Registration Successful. Verify your email using the otp sent to ${user.email}. `,
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
          },
        });
      } else {
        if (existingUser.isEmailVerified) {
          return res.status(409).json({
            message: "Email already registered",
          });
        } else {
          let otp;
          if (
            !existingUser.otpExpires ||
            existingUser.otpExpires <= new Date()
          ) {
            otp = await existingUser.generateOtpAndStore();
            await existingUser.save();
            await sendEmail(
              existingUser.email,
              "Verify Your Shelf Signal Account",
              `Verify using the OTP: ${otp}`,
            );
          }

          res.status(201).json({
            message: `OTP ALREADY SENT TO ${existingUser.email}.`,
            user: {
              id: existingUser._id,
              name: existingUser.name,
              email: existingUser.email,
            },
          });
        }
      }
    } catch (err) {
      console.error(err);
      if (err.code === 11000) {
        return res.status(409).json({
          message: "Email already registered",
        });
      }
      return res.status(500).json({ message: "Internal Server Error" });
    }
  } else {
    res.status(400).json({ message: "Invalid Request" });
  }
});

router.post("/verify", async (req, res) => {
  const { email, otp } = req.body;

  if (typeof email !== "string" || email.trim() === "") {
    return res.status(400).json({ message: "Invalid email" });
  }
  const normEmail = email.toLowerCase().trim();
  if (typeof otp !== "string" || otp.trim() === "" || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: "Invalid Request" });
  }

  try {
    const user = await User.findOne({ email: normEmail });
    if (!user) {
      return res.status(404).json({ message: "NOT FOUND" });
    }
    if (user.isEmailVerified) {
      return res.status(200).json({ message: "Email ALready verified" });
    }

    if (!user.emailOtp || !user.otpExpires) {
      return res.status(400).json({ message: "OTP NOT FOUND" });
    }

    if (user.otpExpires <= new Date()) {
      return res.status(400).json({ message: "OTP EXPIRED" });
    }

    const validOtp = await bcrypt.compare(otp, user.emailOtp);

    if (validOtp) {
      user.isEmailVerified = true;
      user.emailOtp = undefined;
      user.otpExpires = undefined;
      await user.save();
      return res.status(200).json({ message: "Verification Complete" });
    } else {
      return res.status(400).json({ message: "Wrong OTP" });
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "internal Server Eror" });
  }
});
module.exports = router;
