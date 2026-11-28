"use client";

import { useEffect } from "react";

/** After a channel is marked read server-side, refresh badge counts. */
export function ChatReadBeacon() {
  useEffect(() => {
    window.dispatchEvent(new Event("lodgeware:chat-read"));
  }, []);
  return null;
}
