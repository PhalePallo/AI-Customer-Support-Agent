import { ChatMessage } from "../types";

const MAX_HISTORY = 10;
const store = new Map<string, ChatMessage[]>();

export const memoryService = {
  getHistory(conversationId: string): ChatMessage[] {
    return store.get(conversationId) || [];
  },

  add(conversationId: string, message: ChatMessage): void {
    if (!store.has(conversationId)) {
      store.set(conversationId, []);
    }
    const history = store.get(conversationId)!;
    history.push(message);
    if (history.length > MAX_HISTORY) {
      history.splice(0, history.length - MAX_HISTORY);
    }
  },

  clear(conversationId: string): void {
    store.delete(conversationId);
  },
};
