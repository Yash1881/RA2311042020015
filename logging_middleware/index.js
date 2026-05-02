const axios = require('axios');

const AUTH_CONFIG = {
  email: "yg5011@srmist.edu.in",
  name: "Yashwanth",
  rollNo: "RA2311042020015",
  accessCode: "QkbpxH",
  clientID: "28088719-0963-4c8d-8eaa-8650d3a7f5ee",
  clientSecret: "JKrthjvuErcNhtuW"
};

let ACCESS_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJNYXBDbGFpbXMiOnsiYXVkIjoiaHR0cDovLzIwLjI0NC41Ni4xNDQvZXZhbHVhdGlvbi1zZXJ2aWNlIiwiZW1haWwiOiJ5ZzUwMTFAc3JtaXN0LmVkdS5pbiIsImV4cCI6MTc3NzcwMzg2NiwiaWF0IjoxNzc3NzAyOTY2LCJpc3MiOiJBZmZvcmQgTWVkaWNhbCBUZWNobm9sb2dpZXMgUHJpdmF0ZSBMaW1pdGVkIiwianRpIjoiOTJkNjExOTUtNjQ0OS00ZDFhLWExZjctZTk1Y2YxMzQyNjFkIiwibG9jYWxlIjoiZW4tSU4iLCJuYW1lIjoieWFzaHdhbnRoIiwic3ViIjoiMjgwODg3MTktMDk2My00YzhkLThlYWEtODY1MGQzYTdmNWVlIn0sImVtYWlsIjoieWc1MDExQHNybWlzdC5lZHUuaW4iLCJuYW1lIjoieWFzaHdhbnRoIiwicm9sbE5vIjoicmEyMzExMDQyMDIwMDE1IiwiYWNjZXNzQ29kZSI6IlFrYnB4SCIsImNsaWVudElEIjoiMjgwODg3MTktMDk2My00YzhkLThlYWEtODY1MGQzYTdmNWVlIiwiY2xpZW50U2VjcmV0IjoiSktydGhqdnVFcmNOaHR1VyJ9.yu_fnjUTr86Ib6Jh0WeJwQv3vwruo4k3XZzpUl21PT0";

async function refreshToken() {
  try {
    const res = await axios.post(
      "http://20.207.122.201/evaluation-service/auth",
      AUTH_CONFIG,
      { headers: { "Content-Type": "application/json" } }
    );
    ACCESS_TOKEN = res.data.access_token;
    return ACCESS_TOKEN;
  } catch (err) {
    console.error("Token refresh failed:", err.message);
  }
}

const VALID_STACKS = ["backend", "frontend"];
const VALID_LEVELS = ["debug", "info", "warn", "error", "fatal"];
const VALID_PACKAGES_BACKEND = ["cache", "controller", "cron_job", "db", "domain", "handler", "repository", "route", "service"];
const VALID_PACKAGES_FRONTEND = ["api", "component", "hook", "page", "state", "style"];
const VALID_PACKAGES_COMMON = ["auth", "config", "middleware", "utils"];

async function Log(stack, level, pkg, message) {
  if (!VALID_STACKS.includes(stack)) throw new Error(`Invalid stack: ${stack}`);
  if (!VALID_LEVELS.includes(level)) throw new Error(`Invalid level: ${level}`);

  const validPackages = [
    ...VALID_PACKAGES_COMMON,
    ...(stack === "backend" ? VALID_PACKAGES_BACKEND : VALID_PACKAGES_FRONTEND)
  ];
  if (!validPackages.includes(pkg)) throw new Error(`Invalid package: ${pkg}`);

  try {
    const response = await axios.post(
      "http://20.207.122.201/evaluation-service/logs",
      { stack, level, package: pkg, message },
      { headers: { "Content-Type": "application/json", "Authorization": `Bearer ${ACCESS_TOKEN}` } }
    );
    return response.data;
  } catch (error) {
    if (error.response && error.response.status === 401) {
      // Token expired - refresh and retry
      await refreshToken();
      try {
        const retry = await axios.post(
          "http://20.207.122.201/evaluation-service/logs",
          { stack, level, package: pkg, message },
          { headers: { "Content-Type": "application/json", "Authorization": `Bearer ${ACCESS_TOKEN}` } }
        );
        return retry.data;
      } catch (retryErr) {
        console.error("Logging failed after retry:", retryErr.message);
      }
    } else {
      console.error("Logging failed:", error.message);
    }
  }
}

module.exports = { Log, refreshToken };