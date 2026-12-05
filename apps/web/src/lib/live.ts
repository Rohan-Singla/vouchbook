"use client";
import { useEffect, useRef } from "react";

// Not a secret: where the API's WebSocket listens. Next's rewrites do not carry WebSockets.
// The localhost default is for development only; a production page never opens a socket to the visitor's machine.
const WS_URL = process.env.NEXT_PUBLIC_API_WS_URL ?? (process.env.NODE_ENV === "development" ? "ws://localhost:4000/ws" : null);

type Listener = (msg: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
let socket: WebSocket | null = null;
let retry = 1000;

/** One socket per tab, shared by every hook; reconnects with backoff and resubscribes. */
function connect() {
  if (socket || typeof window === "undefined" || !WS_URL) return;
  const ws = new WebSocket(WS_URL);
  socket = ws;
  ws.onopen = () => {
    retry = 1000;
    for (const topic of listeners.keys()) ws.send(JSON.stringify({ subscribe: topic }));
  };
  ws.onmessage = (e) => {
    let msg: { topic?: string };
    try {
      msg = JSON.parse(String(e.data));
    } catch {
      return;
    }
    if (msg.topic) listeners.get(msg.topic)?.forEach((l) => l(msg));
  };
  ws.onclose = () => {
    socket = null;
    if (listeners.size) setTimeout(connect, (retry = Math.min(retry * 2, 30_000)));
  };
}

/**
 * Calls `onUpdate` whenever the projector reports a change on `topic` ("markets" for any market,
 * "market:12" for one). Updates arrive within about a second of the chain.
 */
export function useLive(topic: string | null, onUpdate: Listener) {
  const cb = useRef(onUpdate);
  cb.current = onUpdate;
  useEffect(() => {
    if (!topic) return;
    const l: Listener = (m) => cb.current(m);
    const set = listeners.get(topic) ?? new Set();
    const first = set.size === 0;
    set.add(l);
    listeners.set(topic, set);
    connect();
    if (first && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ subscribe: topic }));
    return () => {
      set.delete(l);
      if (set.size === 0) {
        listeners.delete(topic);
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ unsubscribe: topic }));
      }
    };
  }, [topic]);
}
