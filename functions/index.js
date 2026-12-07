const admin = require("firebase-admin");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const cloudinary = require("cloudinary").v2;

admin.initializeApp();

const cloudinaryApiKey = defineSecret("CLOUDINARY_API_KEY");
const cloudinaryApiSecret = defineSecret("CLOUDINARY_API_SECRET");

// Thay UID bên dưới bằng Firebase UID được phép hủy sự cố.
// Có thể thêm nhiều UID vào danh sách.
const allowedDeleteUids = new Set([
  "THAY_BANG_FIREBASE_UID_CUA_BAN"
]);

exports.cancelIncident = onCall(
  {
    region: "us-central1",
    secrets: [cloudinaryApiKey, cloudinaryApiSecret]
  },
  async request => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Bạn cần đăng nhập.");
    }

    if (!allowedDeleteUids.has(request.auth.uid)) {
      throw new HttpsError("permission-denied", "Bạn không được phép hủy sự cố.");
    }

    const incidentId = String(request.data?.incidentId || "").trim();
    if (!incidentId) {
      throw new HttpsError("invalid-argument", "Thiếu mã sự cố.");
    }

    const incidentRef = admin.firestore()
      .collection("incidents")
      .doc(incidentId);

    const snapshot = await incidentRef.get();

    if (!snapshot.exists) {
      return { deleted: true };
    }

    const incident = snapshot.data() || {};

    // Bảo đảm không xóa hồ sơ nếu ảnh có URL nhưng chưa lưu public_id,
    // vì khi đó không xác định chắc chắn ảnh Cloudinary cần xóa.
    if (incident.photoUrl && !incident.photoPublicId) {
      throw new HttpsError(
        "failed-precondition",
        "Hồ sơ này chưa có mã Cloudinary public_id. Hãy tải lại ảnh trước khi hủy."
      );
    }

    if (incident.photoPublicId) {
      cloudinary.config({
        cloud_name: "uijhzcrz",
        api_key: cloudinaryApiKey.value(),
        api_secret: cloudinaryApiSecret.value()
      });

      const result = await cloudinary.uploader.destroy(
        incident.photoPublicId,
        {
          resource_type: "image",
          invalidate: true
        }
      );

      if (result.result !== "ok" && result.result !== "not found") {
        throw new HttpsError(
          "internal",
          "Cloudinary chưa xác nhận xóa ảnh. Hồ sơ vẫn được giữ lại."
        );
      }
    }

    // Chỉ xóa hồ sơ Firestore sau khi xử lý ảnh thành công.
    await incidentRef.delete();

    return { deleted: true };
  }
);
