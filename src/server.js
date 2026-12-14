import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./db/connect.js";
import { app } from "./app.js";

async function start() {
  await connectDB(env.mongodbUri);
  console.log("[DB] Connected to MongoDB");

  const server = app.listen(env.port, () => {
    console.log(`[Server] MeetMind API running on http://localhost:${env.port}/api/v1`);
  });

  const shutdown = async (signal) => {
    console.log(`[Server] ${signal} received, shutting down gracefully...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((err) => {
  console.error("[StartupError]", err);
  process.exit(1);
});
