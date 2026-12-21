import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Chat, ChatMessage } from '../types';
import { v4 as uuidv4 } from 'uuid';

interface ChatState {
  chats: Chat[];
  activeChatId: string | null;
  detailLogEnabled: boolean;
  downloadLogEnabled: boolean;
  isStreaming: boolean;
  /** Global LLM override: when set, takes priority over any agent's configured model. */
  overrideProviderName: string | null;
  overrideModelId: string | null;

  // Actions
  createChat: () => string;
  deleteChat: (id: string) => void;
  setActiveChat: (id: string) => void;
  addMessage: (chatId: string, message: ChatMessage) => void;
  updateLastAssistantMessage: (chatId: string, content: string) => void;
  setDetailLogEnabled: (enabled: boolean) => void;
  setDownloadLogEnabled: (enabled: boolean) => void;
  setIsStreaming: (streaming: boolean) => void;
  setModelOverride: (providerName: string | null, modelId: string | null) => void;
  getActiveChat: () => Chat | undefined;
  getMessageSequence: (chatId: string) => number;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      chats: [],
      activeChatId: null,
      detailLogEnabled: false,
      downloadLogEnabled: false,
      isStreaming: false,
      overrideProviderName: null,
      overrideModelId: null,

  createChat: () => {
    const id = uuidv4();
    const newChat: Chat = {
      id,
      title: 'New Chat',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    set((state) => ({
      chats: [newChat, ...state.chats],
      activeChatId: id,
    }));
    return id;
  },

  deleteChat: (id: string) => {
    set((state) => {
      const filtered = state.chats.filter((c) => c.id !== id);
      const newActiveId =
        state.activeChatId === id
          ? filtered.length > 0
            ? filtered[0].id
            : null
          : state.activeChatId;
      return { chats: filtered, activeChatId: newActiveId };
    });
  },

  setActiveChat: (id: string) => {
    set({ activeChatId: id });
  },

  addMessage: (chatId: string, message: ChatMessage) => {
    set((state) => ({
      chats: state.chats.map((c) => {
        if (c.id !== chatId) return c;
        const isFirstUserMessage = c.messages.length === 0 && message.role === 'user';
        return {
          ...c,
          title: isFirstUserMessage
            ? message.content.slice(0, 50) + (message.content.length > 50 ? '...' : '')
            : c.title,
          messages: [...c.messages, message],
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  },

  updateLastAssistantMessage: (chatId: string, content: string) => {
    set((state) => ({
      chats: state.chats.map((c) => {
        if (c.id !== chatId) return c;
        const messages = [...c.messages];
        const lastMsg = messages[messages.length - 1];
        if (lastMsg && lastMsg.role === 'assistant') {
          messages[messages.length - 1] = { ...lastMsg, content };
        }
        return { ...c, messages, updatedAt: new Date().toISOString() };
      }),
    }));
  },

  setDetailLogEnabled: (enabled: boolean) => {
    set({ detailLogEnabled: enabled });
  },

  setDownloadLogEnabled: (enabled: boolean) => {
    set({ downloadLogEnabled: enabled });
  },

  setIsStreaming: (streaming: boolean) => {
    set({ isStreaming: streaming });
  },

  setModelOverride: (providerName: string | null, modelId: string | null) => {
    set({ overrideProviderName: providerName, overrideModelId: modelId });
  },

  getActiveChat: () => {
    const state = get();
    return state.chats.find((c) => c.id === state.activeChatId);
  },

  getMessageSequence: (chatId: string) => {
    const state = get();
    const chat = state.chats.find((c) => c.id === chatId);
    if (!chat) return 1;
    // Count user messages to determine sequence number
    return chat.messages.filter((m) => m.role === 'user').length + 1;
  },
}),
    {
      name: 'agent-platform-chats',
      partialize: (state) => ({
        chats: state.chats,
        activeChatId: state.activeChatId,
        overrideProviderName: state.overrideProviderName,
        overrideModelId: state.overrideModelId,
      }),
    }
  )
);
