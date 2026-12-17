import mongoose from "mongoose";

const companySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    logoUrl: {
      type: String,
      default: "",
      trim: true,
    },
    timezone: {
      type: String,
      default: "Asia/Kolkata",
      trim: true,
    },
    // Admin-editable MOM structure (the "CMS" for minutes of meeting)
    momTemplate: {
      headerText: { type: String, default: "", trim: true, maxlength: 300 },
      footerText: { type: String, default: "", trim: true, maxlength: 300 },
      headerImageUrl: { type: String, default: "" },
      footerImageUrl: { type: String, default: "" },
      showEvidence: { type: Boolean, default: true },
      showConsent: { type: Boolean, default: true },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      updatedAt: { type: Date, default: null },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

const Company = mongoose.model("Company", companySchema);
export { Company };
export default { Company };
