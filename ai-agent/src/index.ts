import app from "./app";
import { config } from "./config";
import { logger } from "./lib/logger";

app.listen(config.PORT, () => {
  logger.info("Server started", { port: config.PORT });
});
