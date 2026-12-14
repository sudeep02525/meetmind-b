import rateLimit from "express-rate-limit";

function createLimiter(windowMs, max, message) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message,
      });
    },
  });
}

const authLimiter = createLimiter(
  15 * 60 * 1000,
  100,
  "Too many authentication attempts. Please wait a few minutes and try again."
);

const aiLimiter = createLimiter(
  15 * 60 * 1000,
  60,
  "Too many meeting processing requests. Please wait a moment and try again."
);

export { authLimiter, aiLimiter };
export default { authLimiter, aiLimiter };
