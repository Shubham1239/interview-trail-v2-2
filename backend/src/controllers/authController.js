import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';

// [REFRESH TOKEN] Name of the cookie that carries the refresh token.
const REFRESH_COOKIE = 'refreshToken';

// If a rotated (already used) refresh token shows up again within this window
// we treat it as a harmless race (e.g. two tabs refreshing at the same moment).
// After the window, we treat it as theft and log the user out everywhere.
const REUSE_GRACE_MS = 10 * 1000;

// [REFRESH TOKEN] Access token: short life (15m), sent in the Authorization header.
function signAccessToken(user) {
  return jwt.sign({ sub: user.id.toString() }, process.env.JWT_ACCESS_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  });
}

// [REFRESH TOKEN] Refresh token: long life (7d), signed with a DIFFERENT secret.
// jwtid gives every token a unique id, otherwise two tokens issued in the same
// second would be identical and clash in the database.
function signRefreshToken(user) {
  return jwt.sign({ sub: user.id.toString() }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    jwtid: crypto.randomUUID(),
  });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// [REFRESH TOKEN] Cookie settings. These same options are needed to clear the cookie too.
function cookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true, // JavaScript (and so XSS) cannot read this cookie
    secure: isProd, // HTTPS only in production
    sameSite: isProd ? 'none' : 'lax', // 'none' needs secure; allows frontend/backend on different domains
    path: '/api/auth', // browser sends it ONLY to auth routes, not to every API call
  };
}

// [REFRESH TOKEN] Creates a refresh token, saves its hash in the DB, and puts it in the cookie.
async function issueRefreshToken(res, user) {
  const refreshToken = signRefreshToken(user);
  const expiresAt = new Date(jwt.decode(refreshToken).exp * 1000);

  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt,
  });

  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions(), expires: expiresAt });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
}

export const register = asyncHandler(async function register(req, res) {
  const { name, email, password } = req.body;
  if (!name || !email || !password) throw new ApiError(400, 'Name, email, and password are required');
  if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) throw new ApiError(409, 'An account with that email already exists');

  const passwordHash = await User.hashPassword(password);
  const user = await User.create({ name, email, passwordHash });

  await issueRefreshToken(res, user); // [REFRESH TOKEN]
  res.status(201).json({ token: signAccessToken(user), user: user.toJSON() });
});

export const login = asyncHandler(async function login(req, res) {
  const { email, password } = req.body;
  if (!email || !password) throw new ApiError(400, 'Email and password are required');

  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, 'Incorrect email or password');
  }

  await issueRefreshToken(res, user); // [REFRESH TOKEN]
  res.json({ token: signAccessToken(user), user: user.toJSON() });
});

// [REFRESH TOKEN] NEW. The frontend calls this when the access token has expired
// (or on page load) to get a new access token without asking for the password again.
export const refresh = asyncHandler(async function refresh(req, res) {
  const incoming = req.cookies?.[REFRESH_COOKIE];
  if (!incoming) throw new ApiError(401, 'No refresh token');
  //maan koi new user ya guest jisne abhi login hie nhi kiya 

  // Step 1: signature + expiry check (cheap, no DB needed)
  let payload;
  try {
    payload = jwt.verify(incoming, process.env.JWT_REFRESH_SECRET);
  } catch {
    clearRefreshCookie(res);
    throw new ApiError(401, 'Session expired — please log in again');
  }
  // verify tab nhi hoga maan lo expire hoga ya fhir kisi ne galt vo bheja token 

  // Step 2: it must also exist in our DB (so logout / revoke really works)
  const stored = await RefreshToken.findOne({ tokenHash: hashToken(incoming) });
  if (!stored) {
    clearRefreshCookie(res);
    throw new ApiError(401, 'Session expired — please log in again');
  }
  // DB mein vo tab nhi hoga jab kisi ne revoked token use kiya toh user ke sare token uda diye 

  // Step 3: reuse detection. This token was already rotated once, so it
  // should not come back. If it does (outside the grace window), assume it
  // was stolen and kill every session of this user.
  if (stored.revokedAt) {
    if (Date.now() - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
      await RefreshToken.deleteMany({ user: stored.user });
    }
    clearRefreshCookie(res);
    throw new ApiError(401, 'Session expired — please log in again');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    clearRefreshCookie(res);
    throw new ApiError(401, 'Account no longer exists');
  }
  // normally user hoga pr maan lo admin hata diya user toh vo find nhi hoga 

  // Step 4: rotation. Mark the old token as used, hand out a brand new one.
  stored.revokedAt = new Date();
  await stored.save();
  await issueRefreshToken(res, user);

  res.json({ token: signAccessToken(user), user: user.toJSON() });
});

export const me = asyncHandler(async function me(req, res) {
  res.json(req.user.toJSON());
});

// [REFRESH TOKEN] Logout is now real: we delete the refresh token from the DB,
// so it can never be used to get a new access token again. This route does
// not use requireAuth, because the access token may already be expired when
// the user clicks logout.
// Cookie expire ho gayi
export const logout = asyncHandler(async function logout(req, res) {
  const incoming = req.cookies?.[REFRESH_COOKIE];
  if (incoming) {
    await RefreshToken.deleteOne({ tokenHash: hashToken(incoming) });
  }
  clearRefreshCookie(res);
  res.json({ ok: true });
});
