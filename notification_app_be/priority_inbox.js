const axios = require('axios');
const { Log } = require('../logging_middleware/index.js');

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
}

const TYPE_WEIGHT = {
  "Placement": 3,
  "Result": 2,
  "Event": 1
};

function getScore(notification) {
  const weight = TYPE_WEIGHT[notification.Type] || 0;
  const timestamp = new Date(notification.Timestamp).getTime();
  return (weight * 1_000_000_000_000) + timestamp;
}

function getTopN(notifications, n) {
  return notifications
    .map(n => ({ ...n, score: getScore(n) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

async function main() {
  await getToken();
  await Log("backend", "info", "service", "Priority Inbox service starting");

  const res = await axios.get(
    "http://20.207.122.201/evaluation-service/notifications",
    { headers: { "Authorization": `Bearer ${TOKEN}`, "Content-Type": "application/json" } }
  );

  const notifications = res.data.notifications;
  await Log("backend", "info", "service", `Fetched ${notifications.length} notifications`);

  const top10 = getTopN(notifications, 10);

  console.log("\n===== TOP 10 PRIORITY NOTIFICATIONS =====\n");
  top10.forEach((n, i) => {
    console.log(`${i + 1}. [${n.Type}] ${n.Message}`);
    console.log(`   ID: ${n.ID}`);
    console.log(`   Time: ${n.Timestamp}`);
    console.log(`   Score: ${n.score}\n`);
  });

  await Log("backend", "info", "service", "Priority Inbox completed successfully");
}

main();