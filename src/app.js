import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";

import { env } from "./config/env.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import companyRoutes from "./routes/companyRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";
import meetingRoutes from "./routes/meetingRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import searchRoutes from "./routes/searchRoutes.js";
import momRoutes from "./routes/momRoutes.js";

const app = express();

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);

if (env.nodeEnv !== "test") {
  app.use(morgan("dev"));
}

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(cookieParser());

// Root & health checks
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Verbexa API is running.",
    data: { status: "ok", health: "/health" },
  });
});

app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Verbexa backend is healthy.",
    data: { status: "ok", timestamp: new Date().toISOString() },
  });
});

// API routes
app.use("/auth", authRoutes);
app.use("/", authRoutes);
app.use("/users", userRoutes);
app.use("/companies", companyRoutes);
app.use("/projects", projectRoutes);
app.use("/meetings", meetingRoutes);
app.use("/tasks", taskRoutes);
app.use("/notifications", notificationRoutes);
app.use("/search", searchRoutes);
app.use("/moms", momRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export { app };
export default { app };
