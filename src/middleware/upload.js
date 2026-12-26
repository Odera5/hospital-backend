import multer from "multer";
import path from "path";
import { createUploadStorage } from "../lib/uploadStorage.js";

const allowedExtensions = new Set([
  ".jpeg",
  ".jpg",
  ".png",
  ".gif",
  ".pdf",
  ".doc",
  ".docx",
]);
const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const storage = createUploadStorage({
  prefix: "records",
  localDirectory: path.join("uploads", "records"),
});

// File filter (optional)
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const hasAllowedExtension = allowedExtensions.has(ext);
  const hasAllowedMimeType = allowedMimeTypes.has(String(file.mimetype || ""));

  if (hasAllowedExtension && hasAllowedMimeType) {
    cb(null, true);
  } else {
    cb(new Error("File type not allowed"));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 5,
  },
});

export default upload;
