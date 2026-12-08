const mongoose = require("mongoose");
const { USER_ROLES, USER_STATUSES } = require("../constants/enums");

const userSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      select: false,
      default: "",
    },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.MEMBER,
    },
    status: {
      type: String,
      enum: Object.values(USER_STATUSES),
      default: USER_STATUSES.INVITED,
    },
    avatarUrl: {
      type: String,
      default: "",
    },
    inviteToken: {
      type: String,
      select: false,
      default: undefined,
    },
    inviteExpiresAt: {
      type: Date,
      default: null,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

userSchema.index({ companyId: 1, status: 1 });
userSchema.index({ inviteToken: 1 }, { sparse: true });

const User = mongoose.model("User", userSchema);
module.exports = { User };
