import mongoose from 'mongoose';

// [REFRESH TOKEN] One row per refresh token we have issued.
// We store only a HASH of the token (like a password), never the raw token,
// so a leaked database cannot be used to hijack sessions.
const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    // Set when this token has been used once (rotation). A rotated token must
    // never be used again; if it is, someone probably stole it.
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// TTL index: MongoDB deletes the row automatically once expiresAt has passed,
// so the collection never fills up with dead tokens.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('RefreshToken', refreshTokenSchema);
