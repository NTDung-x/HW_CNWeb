const express = require("express");
const Role = require("../models/Role");
const Permission = require("../models/Permission");
const User = require("../models/User");
const { authenticate, requirePermission } = require("../middlewares/auth");
const { missingPermissions } = require("../utils/rbac");
const {
  fail,
  detail,
  notAllowedFields,
  isObjectId,
  parsePaging,
  parseSort,
  escapeRegex,
  pageMeta,
  roleView,
} = require("../utils/http");

const router = express.Router();
router.use(authenticate);

const countUsers = (roleId) =>
  User.countDocuments({ roles: roleId, status: { $ne: "deleted" } });

async function loadRole(req, res, next) {
  const { roleId } = req.params;
  const role = isObjectId(roleId) ? await Role.findById(roleId) : null;
  if (!role) return fail(res, 404, "ROLE_NOT_FOUND", "Không tìm thấy vai trò.");
  req.role = role;
  next();
}

async function checkPermissionList(perms) {
  if (!Array.isArray(perms) || !perms.every((p) => typeof p === "string")) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Dữ liệu đầu vào không hợp lệ.",
      details: [detail("permissions", "INVALID_TYPE", "permissions phải là mảng mã quyền.")],
    };
  }
  const known = new Set(
    (await Permission.find({ code: { $in: perms } })).map((p) => p.code)
  );
  const unknown = perms.filter((p) => !known.has(p));
  if (unknown.length) {
    return {
      status: 400,
      code: "PERMISSION_NOT_FOUND",
      message: "Danh sách quyền chứa mã không tồn tại.",
      details: unknown.map((p) =>
        detail("permissions", "NOT_FOUND", `Quyền '${p}' không tồn tại.`)
      ),
    };
  }
  return null;
}

// R1: GET /roles
router.get("/", requirePermission("roles:read"), async (req, res) => {
  const q = req.query;
  const details = [];
  const { page, limit } = parsePaging(q, details);
  const sort = parseSort(q.sort || "name", ["name", "code", "createdAt"], details);

  if (q.q !== undefined && String(q.q).length > 0 && String(q.q).trim().length < 2) {
    details.push(detail("q", "INVALID_VALUE", "Từ khóa tìm kiếm phải có tối thiểu 2 ký tự."));
  }
  if (details.length) {
    return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tìm kiếm thất bại", details);
  }

  const filter = {};
  if (q.q && String(q.q).trim().length >= 2) {
    const re = { $regex: escapeRegex(String(q.q).trim()), $options: "i" };
    filter.$or = [{ name: re }, { code: re }];
  }

  const [items, totalItems] = await Promise.all([
    Role.find(filter)
      .sort({ ...sort, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Role.countDocuments(filter),
  ]);

  const counts = await Promise.all(items.map((r) => countUsers(r._id)));
  const data = items.map((r, i) => roleView(r, counts[i]));

  res.json({ data, meta: pageMeta(page, limit, totalItems) });
});

// R2: POST /roles
router.post("/", requirePermission("roles:create"), async (req, res) => {
  const body = req.body || {};
  const details = notAllowedFields(body, ["code", "name", "description", "permissions"]);
  if (details.length) {
    return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", details);
  }

  const perms = body.permissions ?? [];
  const permErr = await checkPermissionList(perms);
  if (permErr) {
    return fail(res, permErr.status, permErr.code, permErr.message, permErr.details);
  }

  const missing = missingPermissions(perms, req.permissions);
  if (missing.length) {
    return fail(
      res,
      403,
      "PRIVILEGE_ESCALATION",
      `Bạn không đủ quyền hạn thực hiện thao tác này.`
    );
  }

  if (body.code && (await Role.exists({ code: String(body.code).trim() }))) {
    return fail(res, 409, "ROLE_CODE_EXISTS", "Vai trò đã tồn tại.");
  }

  const role = await Role.create({
    code: body.code,
    name: body.name,
    description: body.description ?? null,
    permissions: [...new Set(perms)],
  });

  res.status(201).location(`${req.baseUrl}/${role._id}`).json(roleView(role, 0));
});

// R3: GET /roles/:roleId
router.get("/:roleId", requirePermission("roles:read"), loadRole, async (req, res) => {
  const userCount = await countUsers(req.role._id);
  res.json(roleView(req.role, userCount));
});

// R4: PATCH /roles/:roleId
router.patch("/:roleId", requirePermission("roles:update"), loadRole, async (req, res) => {
  const body = req.body || {};
  const details = notAllowedFields(body, ["name", "description"]);
  if (details.length) {
    return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", details);
  }

  if ("name" in body) req.role.name = body.name;
  if ("description" in body) req.role.description = body.description;

  await req.role.save();
  const userCount = await countUsers(req.role._id);
  res.json(roleView(req.role, userCount));
});

// R5: DELETE /roles/:roleId
router.delete("/:roleId", requirePermission("roles:delete"), loadRole, async (req, res) => {
  if (req.role.isSystem) {
    return fail(res, 409, "SYSTEM_ROLE_PROTECTED", "Bạn không đủ quyền hạn thực hiện thao tác này.");
  }
  const used = await countUsers(req.role._id);
  if (used > 0) {
    return fail(res, 409, "ROLE_IN_USE", `Đang trao quyền cho người dùng ${used}.`);
  }

  await req.role.deleteOne();
  res.status(204).end();
});

// RP1: GET /roles/:roleId/permissions
router.get(
  "/:roleId/permissions",
  requirePermission("roles:read"),
  loadRole,
  async (req, res) => {
    const perms = await Permission.find({ code: { $in: req.role.permissions } }).sort({
      resource: 1,
      code: 1,
    });
    const data = perms.map((p) => ({
      code: p.code,
      resource: p.resource,
      action: p.action,
      description: p.description,
    }));
    res.json({ data, meta: { totalItems: data.length } });
  }
);

// RP2: PUT /roles/:roleId/permissions
router.put(
  "/:roleId/permissions",
  requirePermission("roles:update"),
  loadRole,
  async (req, res) => {
    const body = req.body || {};
    const details = notAllowedFields(body, ["permissions"]);
    if (details.length) {
      return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", details);
    }

    if (req.role.isSystem) {
      return fail(
        res,
        409,
        "SYSTEM_ROLE_PROTECTED",
        "Bạn không đủ quyền hạn thực hiện thao tác này."
      );
    }

    const permErr = await checkPermissionList(body.permissions);
    if (permErr) {
      return fail(res, permErr.status, permErr.code, permErr.message, permErr.details);
    }

    // BR-02: Chống leo thang trên phần quyền thêm vào và quyền bị bớt đi
    const oldSet = new Set(req.role.permissions);
    const newSet = new Set(body.permissions);
    const changed = [
      ...[...newSet].filter((p) => !oldSet.has(p)),
      ...[...oldSet].filter((p) => !newSet.has(p)),
    ];
    const missing = missingPermissions(changed, req.permissions);
    if (missing.length) {
      return fail(
        res,
        403,
        "PRIVILEGE_ESCALATION",
        `Bạn không đủ quyền hạn thực hiện thao tác này.`
      );
    }

    req.role.permissions = [...newSet];
    await req.role.save();
    const userCount = await countUsers(req.role._id);
    res.json(roleView(req.role, userCount));
  }
);

module.exports = router;