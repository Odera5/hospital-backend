import fs from "fs";
import path from "path";
import multer from "multer";
import multerS3 from "multer-s3";
import { bucketName, isR2Configured, s3Client } from "./s3.js";

export const createUploadStorage = ({ prefix, localDirectory }) => {
  if (isR2Configured) {
    return multerS3({
      s3: s3Client,
      bucket: bucketName,
      acl: "private",
      contentType: multerS3.AUTO_CONTENT_TYPE,
      key(req, file, cb) {
        const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const ext = path.extname(file.originalname);
        cb(null, `${prefix}/${file.fieldname}-${uniqueSuffix}${ext}`);
      },
    });
  }

  const destination = path.join(process.cwd(), localDirectory);
  fs.mkdirSync(destination, { recursive: true });
  return multer.diskStorage({
    destination,
    filename(req, file, cb) {
      const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      const ext = path.extname(file.originalname);
      cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
    },
  });
};
