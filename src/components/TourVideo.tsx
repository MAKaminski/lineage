"use client";

import { useState } from "react";

export const TOUR_YOUTUBE_ID = "g1RFML4PwVg";
export const TOUR_YOUTUBE_URL = `https://youtu.be/${TOUR_YOUTUBE_ID}`;

/** The tour video on YouTube. Click-to-load facade: no YouTube script or cookie until the viewer presses play, so LCP stays a local JPEG. */
export function TourVideo() {
  const [on, setOn] = useState(false);
  const box = { position: "relative" as const, width: "100%", aspectRatio: "16 / 9", borderRadius: 8, overflow: "hidden", background: "#000" };
  if (on) {
    return (
      <div style={box}>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${TOUR_YOUTUBE_ID}?autoplay=1&rel=0&cc_load_policy=1`}
          title="Lineage in 35 seconds"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
        />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOn(true)}
      aria-label="Play the 35-second tour (YouTube)"
      style={{ ...box, display: "block", padding: 0, border: 0, cursor: "pointer" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/video/lineage-explainer-poster.jpg" alt="" width={1280} height={720} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      <span aria-hidden style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,.45))" }}>
        <span style={{ width: 76, height: 76, borderRadius: "50%", background: "var(--ac)", color: "var(--on-ac)", display: "grid", placeItems: "center", fontSize: 30, boxShadow: "0 10px 40px rgba(0,0,0,.5)" }}>▶</span>
      </span>
    </button>
  );
}
