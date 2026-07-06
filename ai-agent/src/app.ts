import express from "express";
import cors from "cors";
import { errorHandler } from "./middleware/error-handler";
import { requireAuth } from "./middleware/auth";
import healthRouter from "./routes/health";
import authRouter from "./routes/auth";
import ticketsRouter from "./routes/tickets";
import conversationsRouter from "./routes/conversations";
import wahaRouter from "./routes/waha";

const app = express();

app.use(cors());
app.use(express.json());

// Public routes
app.use(healthRouter);
app.use(authRouter);
app.use(wahaRouter);

// Protected routes
app.use("/tickets", requireAuth);
app.use(ticketsRouter);
app.use(conversationsRouter);

app.use(errorHandler);

export default app;
