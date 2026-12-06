require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Permission = require("./models/Permission");
const Role = require("./models/Role");
const User = require("./models/User");

const PERMISSIONS = [
  ["users:read", "Xem danh sách và chi tiết người dùng"],
  ["users:create", "Tạo người dùng"],
  ["users:update", "Sửa thông tin, khóa/mở khóa người dùng"],
  ["users:delete", "Xóa người dùng"],
  ["roles:read", "Xem vai trò và quyền hạn"],
  ["roles:create", "Tạo vai trò"],
  ["roles:update", "Sửa vai trò, thay bộ quyền của vai trò"],
  ["roles:delete", "Xóa vai trò"],
  ["roles:assign", "Gán / gỡ vai trò cho người dùng"],
  ["permissions:read", "Xem danh mục quyền"],
].map(([code, description]) => ({
  code,
  resource: code.split(":")[0],
  action: code.split(":")[1],
  description,
}));

const ROLES = [
  {
    code: "super-admin",
    name: "Quản trị viên",
    isSystem: true,
    permissions: PERMISSIONS.map((p) => p.code),
  },
  {
    code: "user-manager",
    name: "Quản lý người dùng",
    description: "Quản lý người dùng và gán vai trò",
    isSystem: true,
    permissions: [
      "users:read",
      "users:create",
      "users:update",
      "roles:read",
      "roles:assign",
      "permissions:read",
    ],
  },
  {
    code: "auditor",
    name: "Kiểm toán viên",
    description: "Chỉ xem danh sách người dùng, vai trò và quyền",
    isSystem: true,
    permissions: ["users:read", "roles:read", "permissions:read"],
  },
  {
    code: "member",
    name: "Thành viên",
    description: "Người dùng cơ bản, chỉ xem hồ sơ cá nhân",
    isSystem: true,
    permissions: [],
  },
  {
    code: "tro-giang",
    name: "Trợ giảng",
    description: "Vai trò tùy chỉnh hỗ trợ theo dõi danh sách lớp",
    isSystem: false,
    permissions: ["users:read", "roles:read"],
  },
];

const USERS = [
  {
    email: "admin@sis.hust.edu.vn",
    fullName: "Nguyễn Trí Dũng",
    phone: "+84912345678",
    password: "Admin@1234",
    roles: ["super-admin"],
  },
  {
    email: "manager@sis.hust.edu.vn",
    fullName: "Manager A",
    phone: "+84912345679",
    password: "User@1234",
    roles: ["user-manager"],
  },
  {
    email: "auditor@sis.hust.edu.vn",
    fullName: "Auditor B",
    phone: "+84912345680",
    password: "User@1234",
    roles: ["auditor"],
  },

  {
    email: "trogiang@sis.hust.edu.vn",
    fullName: "Trợ Giảng A",
    phone: null,
    password: "User@1234",
    roles: ["tro-giang"],
  },
  {
    email: "member1@sis.hust.edu.vn",
    fullName: "Member 1",
    phone: null,
    password: "User@1234",
    roles: ["member"],
  },
  {
    email: "member2@sis.hust.edu.vn",
    fullName: "Member 2",
    phone: null,
    password: "User@1234",
    roles: ["member"],
  },

  {
    email: "gv.admin@sis.hust.edu.vn",
    fullName: "Admin (GV)",
    phone: null,
    password: "GvAdmin@1234",
    roles: ["super-admin"],
  },
  {
    email: "gv.manager@sis.hust.edu.vn",
    fullName: "Manager (GV)",
    phone: null,
    password: "GvManager@1234",
    roles: ["user-manager"],
  },
  {
    email: "gv.auditor@sis.hust.edu.vn",
    fullName: "Auditor (GV)",
    phone: null,
    password: "GvAuditor@1234",
    roles: ["auditor"],
  },
  {
    email: "gv.member@sis.hust.edu.vn",
    fullName: "Member (GV)",
    phone: null,
    password: "GvMember@1234",
    roles: ["member"],
  },
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([
    Permission.deleteMany({}),
    Role.deleteMany({}),
    User.deleteMany({}),
  ]);
  await Promise.all([Permission.init(), Role.init(), User.init()]);
  await Permission.insertMany(PERMISSIONS);
  const roles = await Role.insertMany(ROLES);
  const roleId = Object.fromEntries(roles.map((r) => [r.code, r._id]));

  for (const u of USERS) {
    await User.create({
      email: u.email,
      fullName: u.fullName,
      phone: u.phone ?? null,
      passwordHash: await bcrypt.hash(u.password, 10),
      roles: u.roles.map((code) => roleId[code]),
    });
  }

  console.log(
    `Đã tạo ${PERMISSIONS.length} quyền, ${roles.length} role, ${USERS.length} người dùng.`
  );
  await mongoose.disconnect();
})();