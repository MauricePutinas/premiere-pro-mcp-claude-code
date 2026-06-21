import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const Blob: React.FC<{ color: string; x: number; y: number; size: number; o: number }> = ({ color, x, y, size, o }) => (
  <div
    style={{
      position: "absolute",
      left: `${x}%`,
      top: `${y}%`,
      width: size,
      height: size,
      transform: "translate(-50%,-50%)",
      borderRadius: "50%",
      background: `radial-gradient(circle, ${color} 0%, transparent 64%)`,
      filter: "blur(60px)",
      opacity: o,
      mixBlendMode: "screen",
    }}
  />
);

/** Black-background light-leak loop. Drop on a higher track with SCREEN blend. */
export const LightLeakLoop: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const edge = interpolate(frame, [0, 10, durationInFrames - 10, durationInFrames], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: "#000", opacity: edge }}>
      <Blob color="#ff8a3a" x={interpolate(frame, [0, durationInFrames], [-8, 62], clamp)} y={32} size={1000} o={0.75} />
      <Blob color="#00e7d4" x={interpolate(frame, [0, durationInFrames], [85, 28], clamp)} y={68} size={880} o={0.5} />
      <Blob color="#8cff3a" x={48} y={interpolate(frame, [0, durationInFrames], [110, 40], clamp)} size={620} o={0.35} />
      <div style={{ position: "absolute", inset: 0, mixBlendMode: "screen" }}>
        <div
          style={{
            position: "absolute",
            top: "-20%",
            left: `${interpolate(frame, [0, durationInFrames], [-40, 120], clamp)}%`,
            width: "28%",
            height: "140%",
            transform: "rotate(16deg)",
            background: "linear-gradient(90deg, transparent, #fff7e6, transparent)",
            filter: "blur(44px)",
            opacity: 0.55,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

/** Animated film grain. Drop on a higher track with OVERLAY blend at low opacity. */
export const GrainLoop: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#7f7f7f" }}>
      <svg width={width} height={height}>
        <filter id="grainloop">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame} stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grainloop)" opacity="0.6" />
      </svg>
    </AbsoluteFill>
  );
};
