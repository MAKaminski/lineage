"use client";

import { useState } from "react";

export const TOUR_SRC = "/video/lineage-explainer.mp4";
export const TOUR_SECONDS = 46;

/** The tour video, self-hosted. Click-to-load facade: the 2.7 MB mp4 is fetched only when the viewer presses play, so LCP stays a local JPEG. */
export function TourVideo() {
  const [on, setOn] = useState(false);
  const box = { position: "relative" as const, width: "100%", aspectRatio: "16 / 9", borderRadius: 8, overflow: "hidden", background: "#000" };
  if (on) {
    return (
      <div style={box}>
        <video
          src={TOUR_SRC}
          poster="/video/lineage-explainer-poster.jpg"
          controls
          autoPlay
          playsInline
          preload="auto"
          title={`Lineage in ${TOUR_SECONDS} seconds`}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "#000" }}
        >
          <track kind="captions" src="/video/lineage-explainer.vtt" srcLang="en" label="English" default />
        </video>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOn(true)}
      aria-label={`Play the ${TOUR_SECONDS}-second tour`}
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
