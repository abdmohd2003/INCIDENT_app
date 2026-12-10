"use client";
import { io, type Socket } from "socket.io-client";
import { apiClient } from "@/lib/api/client";
let socket: Socket | null = null;
type ConnectionState = "connecting" | "connected" | "offline";
let connectionState: ConnectionState = "connecting";
const listeners = new Set<() => void>();
const setConnectionState = (state: ConnectionState) => { connectionState = state; for (const listener of listeners) listener(); };
export const getConnectionStatus = () => connectionState;
export const subscribeConnection = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function getSocket() {
  if (!socket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
    const origin = new URL(url, window.location.origin).origin;
    socket = io(origin, {
      autoConnect: false, transports: ["websocket"],
      auth: (callback) => {
        apiClient<{ ticket: string }>("/auth/realtime-ticket", { method: "POST" })
          .then(({ ticket }) => callback({ ticket }))
          .catch(() => callback({ ticket: "" }));
      },
    });
    socket.on("connect", () => setConnectionState("connected"));
    socket.on("disconnect", () => setConnectionState("offline"));
    socket.on("connect_error", () => setConnectionState("offline"));
  }
  return socket;
}
export const connectSocket = () => { const current = getSocket(); if (!current.connected) { setConnectionState("connecting"); current.connect(); } return current; };
export const disconnectSocket = () => { socket?.disconnect(); socket = null; setConnectionState("offline"); };
