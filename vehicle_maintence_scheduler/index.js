const axios = require('axios');
const { Log, refreshToken } = require('../logging_middleware/index.js');

const AUTH_CONFIG = {
  email: "yg5011@srmist.edu.in",
  name: "Yashwanth",
  rollNo: "RA2311042020015",
  accessCode: "QkbpxH",
  clientID: "28088719-0963-4c8d-8eaa-8650d3a7f5ee",
  clientSecret: "JKrthjvuErcNhtuW"
};

let TOKEN = "";

async function getToken() {
  const res = await axios.post(
    "http://20.207.122.201/evaluation-service/auth",
    AUTH_CONFIG,
    { headers: { "Content-Type": "application/json" } }
  );
  TOKEN = res.data.access_token;
  return TOKEN;
}

function getHeaders() {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${TOKEN}`
  };
}

function knapsack(vehicles, capacity) {
  const n = vehicles.length;
  const memo = new Map();

  function dp(i, remaining) {
    if (i === n || remaining === 0) return 0;
    const key = `${i},${remaining}`;
    if (memo.has(key)) return memo.get(key);
    let result = dp(i + 1, remaining);
    if (vehicles[i].Duration <= remaining) {
      result = Math.max(result, vehicles[i].Impact + dp(i + 1, remaining - vehicles[i].Duration));
    }
    memo.set(key, result);
    return result;
  }

  function getSelected() {
    const selected = [];
    let remaining = capacity;
    for (let i = 0; i < n; i++) {
      if (remaining === 0) break;
      const withoutThis = dp(i + 1, remaining);
      const withThis = vehicles[i].Duration <= remaining
        ? vehicles[i].Impact + dp(i + 1, remaining - vehicles[i].Duration)
        : -1;
      if (withThis > withoutThis) {
        selected.push(vehicles[i]);
        remaining -= vehicles[i].Duration;
      }
    }
    return selected;
  }

  dp(0, capacity);
  return getSelected();
}

async function main() {
  try {
    // Always get fresh token first
    console.log("Getting fresh token...");
    await getToken();
    console.log("Token obtained successfully!\n");

    await Log("backend", "info", "service", "Vehicle Maintenance Scheduler starting");

    const [depotsRes, vehiclesRes] = await Promise.all([
      axios.get("http://20.207.122.201/evaluation-service/depots", { headers: getHeaders() }),
      axios.get("http://20.207.122.201/evaluation-service/vehicles", { headers: getHeaders() })
    ]);

    const depots = depotsRes.data.depots;
    const vehicles = vehiclesRes.data.vehicles;

    await Log("backend", "info", "service", `Fetched ${depots.length} depots and ${vehicles.length} vehicles`);
    console.log(`Total depots: ${depots.length}`);
    console.log(`Total vehicles: ${vehicles.length}\n`);

    for (const depot of depots) {
      await Log("backend", "info", "service", `Processing depot ${depot.ID} with ${depot.MechanicHours} mechanic hours`);

      const selected = knapsack(vehicles, depot.MechanicHours);
      const totalImpact = selected.reduce((sum, v) => sum + v.Impact, 0);
      const totalHours = selected.reduce((sum, v) => sum + v.Duration, 0);

      console.log(`===== DEPOT ${depot.ID} (Budget: ${depot.MechanicHours} hours) =====`);
      console.log(`Selected ${selected.length} vehicles`);
      console.log(`Total Impact Score: ${totalImpact}`);
      console.log(`Total Hours Used: ${totalHours}/${depot.MechanicHours}`);
      console.log("Selected Vehicle Task IDs:");
      selected.forEach(v => console.log(`  - ${v.TaskID} | Duration: ${v.Duration}h | Impact: ${v.Impact}`));
      console.log("");

      await Log("backend", "info", "service", `Depot ${depot.ID}: impact=${totalImpact}, hours=${totalHours}/${depot.MechanicHours}, vehicles=${selected.length}`);
    }

    await Log("backend", "info", "service", "Vehicle Maintenance Scheduler completed successfully");
    console.log("Done!");

  } catch (error) {
    await Log("backend", "fatal", "service", `Scheduler failed: ${error.message}`);
    console.error("Error:", error.message);
  }
}

main();