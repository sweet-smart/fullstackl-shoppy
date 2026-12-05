const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

function loadEnv() {
  const backendEnv = path.resolve(__dirname, "..", ".env");
  const workspaceEnv = path.resolve(__dirname, "..", "..", ".env");

  if (fs.existsSync(backendEnv)) {
    dotenv.config({ path: backendEnv });
  } else if (fs.existsSync(workspaceEnv)) {
    dotenv.config({ path: workspaceEnv });
  } else {
    dotenv.config();
  }
}

module.exports = loadEnv;
