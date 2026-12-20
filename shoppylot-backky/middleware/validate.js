const { validationResult } = require("express-validator");

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const list = errors.array();
    const first = list[0];
    const message =
      (first && (first.msg || first.message)) ||
      "Validation failed";
    return res.status(400).json({
      error: message,
      details: list,
    });
  }
  next();
}

module.exports = { validate };
