const jwt = require("jsonwebtoken");

const authMiddleware = (req, res, next) => {
  let token;
  console.log("Authorization:", req.headers.authorization);
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer ")
  ) {
    token = req.headers.authorization.slice(7);

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
      return next();
    } catch (err) {
      console.error(err);
      return res.status(401).json({
        message: "Invalid or expired token",
      });
    }
  }
  return res.status(401).json({
    message: "Authentication required",
  });
};

module.exports = authMiddleware;
