import dns from "dns";
import mongoose from "mongoose";
import { env } from "../config/env.js";

let isConnected = false;

async function ensureSrvDnsIfNeeded(uri) {
  if (!uri || !uri.startsWith("mongodb+srv://")) return;
  try {
    const hostPart = uri.replace("mongodb+srv://", "").split("/")[0].split("@").pop();
    await dns.promises.resolveSrv(`_mongodb._tcp.${hostPart}`);
  } catch (err) {
    if (err && (err.code === "ECONNREFUSED" || err.code === "ETIMEOUT")) {
      dns.setServers(["8.8.8.8", "1.1.1.1"]);
    }
  }
}

async function connectDB(uri = env.mongodbUri) {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set("strictQuery", true);
  await ensureSrvDnsIfNeeded(uri);

  await mongoose.connect(uri, {
    autoIndex: true,
    serverSelectionTimeoutMS: 15000,
  });

  isConnected = true;
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

export { connectDB, disconnectDB };
export default { connectDB, disconnectDB };
