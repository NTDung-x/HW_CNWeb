const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { fail } = require("../utils/http");

async function authenticate(req, res, next) {
  const match = (req.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return fail(
      res,
      401,
      "UNAUTHENTICATED",
      "Vui lòng đăng nhập lại."
    );
  }

  let payload;
  try {
    payload = jwt.verify(match[1], process.env.JWT_SECRET);
  } catch (err) {
    return err.name === "TokenExpiredError"
      ? fail(res, 401, "TOKEN_EXPIRED", "Vui lòng đăng nhập lại.")
      : fail(res, 401, "INVALID_TOKEN", "Vui lòng đăng nhập lại.");
  }

  const user = await User.findById(payload.sub).populate("roles");
  if (!user || user.status !== "active") {
    return fail(res, 401, "INVALID_TOKEN", "Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.");
  }

  req.user = user;
  req.permissions = new Set(user.roles.flatMap((r) => r.permissions));
  next();
}

function requirePermission(...codes) {
  return (req, res, next) => {
    const missing = codes.filter((c) => !req.permissions.has(c));
    if (missing.length) {
      return fail(
        res,
        403,
        "FORBIDDEN",
        `Bạn không đủ quyền hạn thực hiện thao tác này.`
      );
    }
    next();
  };
}

module.exports = { authenticate, requirePermission };