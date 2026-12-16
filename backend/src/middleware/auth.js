const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { normalizeRole, getRoleDisplayLabel } = require('../utils/roles');

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'lifelinksecretkey123');

      // Get user from the token (exclude password)
      req.user = await User.findById(decoded.id).select('-password');

      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Not authorized, user not found' });
      }

      if (req.user.passwordChangedAt && decoded.iat) {
        const changedAtSec = Math.floor(new Date(req.user.passwordChangedAt).getTime() / 1000);
        if (decoded.iat < changedAtSec) {
          return res.status(401).json({ success: false, message: 'Password was recently changed. Please log in again.' });
        }
      }

      next();
    } catch (error) {
      return res.status(401).json({ success: false, message: 'Not authorized, invalid or expired session' });
    }
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized, no token' });
  }
};

// Grant access to specific roles (handles canonical REQUEST_BLOOD_USER/DONOR + legacy aliases cleanly)
const authorize = (...roles) => {
  const normalizedAllowed = roles.map((r) => normalizeRole(r) || r);
  return (req, res, next) => {
    const userRawRole = req.user ? req.user.role : '';
    const userCanonicalRole = normalizeRole(userRawRole) || userRawRole;
    if (!req.user || !normalizedAllowed.includes(userCanonicalRole)) {
      return res.status(403).json({
        success: false,
        message: `Account role '${getRoleDisplayLabel(userRawRole) || 'none'}' is not authorized to access this route`
      });
    }
    next();
  };
};

module.exports = { protect, authorize };
