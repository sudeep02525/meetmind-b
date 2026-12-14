import { ApiError } from "../utils/ApiError.js";

function formatZodIssues(issues) {
  return issues.map((issue) => ({
    field: issue.path.join(".") || "body",
    message: issue.message,
  }));
}

function validate(schemas = {}) {
  return (req, _res, next) => {
    try {
      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params);
        if (!parsed.success) {
          return next(
            ApiError.validation("Invalid route parameters.", formatZodIssues(parsed.error.issues))
          );
        }
        req.params = parsed.data;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query);
        if (!parsed.success) {
          return next(
            ApiError.validation("Invalid query parameters.", formatZodIssues(parsed.error.issues))
          );
        }
        req.validatedQuery = parsed.data;
      }

      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body);
        if (!parsed.success) {
          return next(
            ApiError.validation(
              "Please check the highlighted fields.",
              formatZodIssues(parsed.error.issues)
            )
          );
        }
        req.body = parsed.data;
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export { validate };
export default { validate };
