import React from "react";
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadMono } from "@remotion/google-fonts/AzeretMono";

const mono = loadMono();
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export type StyleName = "neural" | "stadium" | "datagrid" | "glass";

export interface StylePreset {
  accent: string;
  accent2: string;
  bg: string;
  grade: "neon" | "teal-orange" | "mono" | "none";
  gradeStrength: number;
  titleStyle: "stack" | "spread" | "minimal";
  lightLeak: boolean;
  showNeuralField: boolean;
}

/** Per-style defaults so picking a style alone already looks right. */
export const STYLE_PRESETS: Record<StyleName, StylePreset> = {
  neural: { accent: "#00e7d4", accent2: "#8cff3a", bg: "#031018", grade: "neon", gradeStrength: 1.0, titleStyle: "stack", lightLeak: true, showNeuralField: true },
  stadium: { accent: "#00e7d4", accent2: "#ff8a3a", bg: "#041a24", grade: "teal-orange", gradeStrength: 1.4, titleStyle: "spread", lightLeak: true, showNeuralField: false },
  datagrid: { accent: "#00e7d4", accent2: "#8cff3a", bg: "#021019", grade: "neon", gradeStrength: 1.25, titleStyle: "stack", lightLeak: false, showNeuralField: false },
  glass: { accent: "#00e7d4", accent2: "#8cff3a", bg: "#08222e", grade: "neon", gradeStrength: 0.9, titleStyle: "minimal", lightLeak: true, showNeuralField: false },
};

interface BgProps {
  accent: string;
  accent2: string;
}

/** STADIUM — sharp broadcast god-rays with bright cores, source glow, dust motes. */
export const StadiumBg: React.FC<BgProps> = ({ accent, accent2 }) => {
  const frame = useCurrentFrame();
  const { height } = useVideoConfig();
  const S = height / 1080;
  const rise = interpolate(frame, [0, 28], [0, 1], clamp);
  const rays = [];
  for (let i = 0; i < 9; i++) {
    const ang = -52 + i * 13 + Math.sin(frame / 40 + i) * 2;
    const flick = 0.5 + 0.5 * Math.abs(Math.sin(frame / 13 + i * 1.7));
    const col = i % 2 ? "#ecfbff" : accent;
    rays.push(
      <div
        key={`r${i}`}
        style={{
          position: "absolute",
          top: "-34%",
          left: "50%",
          width: 200 * S,
          height: "170%",
          transformOrigin: "top center",
          transform: `translateX(-50%) rotate(${ang}deg)`,
          opacity: flick * rise,
          mixBlendMode: "screen",
        }}
      >
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(to bottom, ${col}, transparent 70%)`, filter: "blur(34px)", opacity: 0.4 }} />
        <div style={{ position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", width: 11 * S, height: "82%", background: `linear-gradient(to bottom, #ffffff, ${col} 20%, transparent 72%)`, filter: "blur(2px)", opacity: 0.9 }} />
      </div>,
    );
  }
  return (
    <AbsoluteFill style={{ opacity: rise }}>
      <AbsoluteFill style={{ background: "linear-gradient(180deg,#06212f 0%, #031018 55%, #01060b 100%)" }} />
      <div style={{ position: "absolute", top: "-12%", left: "50%", transform: "translateX(-50%)", width: 720 * S, height: 380 * S, background: `radial-gradient(ellipse at 50% 0%, #ffffff 0%, ${accent} 25%, transparent 62%)`, filter: "blur(42px)", opacity: 0.5, mixBlendMode: "screen" }} />
      {rays}
      <div style={{ position: "absolute", bottom: "-14%", left: "50%", transform: "translateX(-50%)", width: "130%", height: "42%", background: `radial-gradient(ellipse at 50% 100%, ${accent} 0%, transparent 62%)`, filter: "blur(55px)", opacity: 0.5, mixBlendMode: "screen" }} />
      {Array.from({ length: 22 }).map((_, i) => {
        const x = random(`dx${i}`) * 100;
        const fall = (random(`dy${i}`) * 100 + frame * 0.15) % 110;
        const tw = 0.3 + 0.7 * Math.abs(Math.sin(frame / 18 + i));
        return (
          <div
            key={`d${i}`}
            style={{ position: "absolute", left: `${x}%`, top: `${fall}%`, width: 3 * S, height: 3 * S, borderRadius: "50%", background: "#ecfbff", boxShadow: `0 0 ${8 * S}px ${i % 3 ? accent : accent2}`, opacity: tw * 0.5 * rise }}
          />
        );
      })}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% -10%, transparent 30%, rgba(0,0,0,0.5) 90%)", pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};

/** DATA-GRID — prominent perspective floor + back wall + glowing horizon + HUD (AI control room). */
export const DataGridBg: React.FC<BgProps> = ({ accent, accent2 }) => {
  const frame = useCurrentFrame();
  const { height } = useVideoConfig();
  const S = height / 1080;
  const rise = interpolate(frame, [0, 28], [0, 1], clamp);
  const scrollY = (frame * 5) % 70;
  const scanY = interpolate(frame % 130, [0, 130], [-8, 112]);
  const grid = (alpha: string) => `linear-gradient(${accent}${alpha} 1.5px, transparent 1.5px), linear-gradient(90deg, ${accent}${alpha} 1.5px, transparent 1.5px)`;
  const tick: React.CSSProperties = { position: "absolute", fontFamily: mono.fontFamily, fontSize: 16 * S, letterSpacing: 2, color: accent, opacity: 0.6 * rise };
  return (
    <AbsoluteFill style={{ opacity: rise, background: "linear-gradient(180deg,#02131d,#01070c)" }}>
      {/* back wall grid (faint, fades up) */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "57%",
          backgroundImage: grid("22"),
          backgroundSize: "70px 70px",
          opacity: 0.5,
          WebkitMaskImage: "linear-gradient(to bottom, transparent, #000 85%)",
          maskImage: "linear-gradient(to bottom, transparent, #000 85%)",
        }}
      />
      {/* floor grid (perspective, bright + glow) */}
      <div style={{ position: "absolute", left: "-60%", right: "-60%", bottom: "-6%", height: "70%", perspective: 560 }}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: "rotateX(74deg)",
            transformOrigin: "bottom center",
            backgroundImage: grid("aa"),
            backgroundSize: "70px 70px",
            backgroundPosition: `0px ${scrollY}px`,
            filter: `drop-shadow(0 0 ${6 * S}px ${accent})`,
          }}
        />
      </div>
      {/* glowing horizon */}
      <div style={{ position: "absolute", top: "57%", left: 0, right: 0, height: 3, background: accent, boxShadow: `0 0 ${26 * S}px ${accent}, 0 0 ${64 * S}px ${accent}`, opacity: 0.9 * rise }} />
      {/* scan */}
      <div style={{ position: "absolute", top: `${scanY}%`, left: 0, right: 0, height: 70 * S, background: `linear-gradient(${accent}00, ${accent}40, ${accent}00)`, mixBlendMode: "screen" }} />
      {/* HUD ticks */}
      <div style={{ ...tick, top: 40 * S, left: 48 * S }}>◰ SYS.READY</div>
      <div style={{ ...tick, top: 40 * S, right: 48 * S, color: accent2 }}>{("00" + (frame % 100)).slice(-3)} · LIVE</div>
      <div style={{ ...tick, bottom: 40 * S, left: 48 * S }}>// MP.ENGINE</div>
      <div style={{ ...tick, bottom: 40 * S, right: 48 * S }}>↳ RENDER ▸▸</div>
      {/* focus vignette */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 42%, transparent 38%, rgba(0,0,0,0.55) 100%)", pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};

const SoftBlob: React.FC<{ color: string; x: number; y: number; size: number; o: number }> = ({ color, x, y, size, o }) => (
  <div
    style={{
      position: "absolute",
      left: `${x}%`,
      top: `${y}%`,
      width: size,
      height: size,
      transform: "translate(-50%,-50%)",
      borderRadius: "50%",
      background: `radial-gradient(circle, ${color} 0%, transparent 66%)`,
      filter: "blur(70px)",
      opacity: o,
      mixBlendMode: "screen",
    }}
  />
);

/** GLASS — premium glassmorphism: soft bokeh + frosted light, clean and elegant. */
export const GlassBg: React.FC<BgProps> = ({ accent, accent2 }) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const S = height / 1080;
  const rise = interpolate(frame, [0, 30], [0, 1], clamp);
  const d = interpolate(frame, [0, durationInFrames], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ opacity: rise, background: "linear-gradient(160deg,#08222e 0%, #041521 52%, #020c14 100%)" }}>
      <SoftBlob color={accent} x={26 + d * 8} y={30} size={820 * S} o={0.5} />
      <SoftBlob color={accent2} x={74 - d * 6} y={70} size={700 * S} o={0.4} />
      <SoftBlob color="#ecfbff" x={52} y={46} size={420 * S} o={0.18} />
      {/* diagonal glass streaks */}
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            top: "-20%",
            left: `${15 + i * 28 + d * 6}%`,
            width: 180 * S,
            height: "140%",
            transform: "rotate(20deg)",
            background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.05), transparent)",
            filter: "blur(8px)",
          }}
        />
      ))}
    </AbsoluteFill>
  );
};

/** A frosted glass card (used behind the logo in the 'glass' style). */
export const GlassCard: React.FC<{ accent: string; w: number; h: number; S: number }> = ({ accent, w, h, S }) => (
  <div
    style={{
      position: "absolute",
      left: "50%",
      top: "50%",
      transform: "translate(-50%,-50%)",
      width: w,
      height: h,
      borderRadius: 28 * S,
      background: "linear-gradient(135deg, rgba(255,255,255,0.13), rgba(255,255,255,0.02))",
      border: "1px solid rgba(255,255,255,0.22)",
      boxShadow: `0 ${22 * S}px ${64 * S}px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.3), 0 0 ${46 * S}px ${accent}3a`,
      overflow: "hidden",
    }}
  >
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "45%", background: "linear-gradient(180deg, rgba(255,255,255,0.15), transparent)" }} />
    <div style={{ position: "absolute", top: "-30%", left: "-12%", width: "55%", height: "160%", transform: "rotate(20deg)", background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.11), transparent)", filter: "blur(6px)" }} />
  </div>
);

/** L-shaped HUD corner bracket. */
const Bracket: React.FC<{ corner: "tl" | "tr" | "bl" | "br"; accent: string; len: number; S: number }> = ({ corner, accent, len, S }) => {
  const pos: React.CSSProperties = { position: "absolute" };
  if (corner[0] === "t") pos.top = 0; else pos.bottom = 0;
  if (corner[1] === "l") pos.left = 0; else pos.right = 0;
  const glow = `0 0 ${8 * S}px ${accent}`;
  return (
    <>
      <div style={{ ...pos, width: len, height: 2 * S, background: accent, boxShadow: glow }} />
      <div style={{ ...pos, width: 2 * S, height: len, background: accent, boxShadow: glow }} />
    </>
  );
};

/** Style-specific treatment drawn over the logo (lens flare / HUD frame). */
export const LogoDecor: React.FC<{ style: StyleName; accent: string; accent2: string; frame: number; S: number }> = ({ style, accent, accent2, frame, S }) => {
  if (style === "stadium") {
    const o = interpolate(frame, [26, 34, 60, 110], [0, 1, 0.55, 0.3], clamp);
    const streak = interpolate(frame, [26, 38], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    return (
      <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 540 * S, height: 540 * S, opacity: o, mixBlendMode: "screen", pointerEvents: "none" }}>
        <div style={{ position: "absolute", top: "50%", left: "50%", transform: `translate(-50%,-50%) scaleX(${streak})`, width: "150%", height: 4 * S, background: `linear-gradient(90deg, transparent, ${accent}, #fff, ${accent}, transparent)`, filter: `blur(${2 * S}px)`, boxShadow: `0 0 ${22 * S}px ${accent}` }} />
        <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 3 * S, height: "72%", background: "linear-gradient(transparent, #fff, transparent)", filter: `blur(${1 * S}px)`, opacity: 0.8 }} />
        <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 64 * S, height: 64 * S, borderRadius: "50%", background: `radial-gradient(circle, #fff 0%, ${accent} 30%, transparent 70%)` }} />
        {[-0.4, 0.42, 0.62].map((p, i) => (
          <div key={i} style={{ position: "absolute", top: "50%", left: `${50 + p * 55}%`, transform: "translate(-50%,-50%)", width: (14 + i * 9) * S, height: (14 + i * 9) * S, borderRadius: "50%", border: `1px solid ${i % 2 ? accent2 : accent}`, opacity: 0.4 }} />
        ))}
      </div>
    );
  }
  if (style === "datagrid") {
    const draw = interpolate(frame, [22, 42], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    const box = 410 * S;
    const scanY = interpolate(frame % 90, [0, 90], [8, 92], clamp);
    const label: React.CSSProperties = { position: "absolute", fontFamily: mono.fontFamily, fontSize: 14 * S, letterSpacing: 2, color: accent };
    return (
      <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: box, height: box, opacity: draw, pointerEvents: "none" }}>
        <Bracket corner="tl" accent={accent} len={48 * S} S={S} />
        <Bracket corner="tr" accent={accent} len={48 * S} S={S} />
        <Bracket corner="bl" accent={accent} len={48 * S} S={S} />
        <Bracket corner="br" accent={accent} len={48 * S} S={S} />
        <div style={{ position: "absolute", top: `${scanY}%`, left: "7%", right: "7%", height: 2 * S, background: `${accent}88`, boxShadow: `0 0 ${8 * S}px ${accent}`, mixBlendMode: "screen" }} />
        <div style={{ ...label, top: -26 * S, left: 0 }}>ID · MP</div>
        <div style={{ ...label, bottom: -26 * S, right: 0, color: accent2 }}>LOCK ▣</div>
      </div>
    );
  }
  return null;
};
