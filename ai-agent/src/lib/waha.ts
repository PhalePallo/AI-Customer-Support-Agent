import { config } from "../config";

export const wahaClient = {
  async sendText(chatId: string, text: string): Promise<void> {
    const response = await fetch(`${config.WAHA_BASE_URL}/api/sendText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId,
        text,
        session: "default",
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`WAHA send failed (${response.status}): ${body}`);
    }
  },
};
