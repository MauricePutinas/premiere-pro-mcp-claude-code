import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  random,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
  Easing,
} from "remotion";
import { loadFont as loadAntonio } from "@remotion/google-fonts/Antonio";
import { loadFont as loadMono } from "@remotion/google-fonts/AzeretMono";
import { StadiumBg, DataGridBg, GlassBg, GlassCard, LogoDecor, StyleName, STYLE_PRESETS } from "./styles";

const antonio = loadAntonio();
const mono = loadMono();

export type Grade = "neon" | "teal-orange" | "mono" | "none";
export type TitleStyle = "stack" | "spread" | "minimal";

export type IntroProps = {
  title: string;
  subtitle?: string;
  logoSrc?: string;
  accent?: string;
  accent2?: string;
  bg?: string;
  durationInFrames?: number;
  showNeuralField?: boolean;
  grade?: Grade;
  gradeStrength?: number;
  titleStyle?: TitleStyle;
  titleTracking?: number;
  lightLeak?: boolean;
  style?: StyleName;
};

/** Minimal defaults; everything else is resolved from STYLE_PRESETS[style]. */
export const brandIntroDefaults: IntroProps = {
  title: "M.P",
  subtitle: "KI · AUTOMATISIERUNG · VIDEO",
  durationInFrames: 180,
  style: "neural",
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Cinematic color grade as blend overlays (teal & orange, mono, neon). Stronger + scalable. */
const GradeOverlay: React.FC<{ grade: Grade; accent: string; strength: number }> = ({ grade, accent, strength }) => {
  if (!grade || grade === "none") return null;
  const k = strength;
  if (grade === "mono") {
    return (
      <>
        <AbsoluteFill style={{ background: "#7d7d7d", mixBlendMode: "saturation", opacity: Math.min(1, 0.9 * k) }} />
        <AbsoluteFill style={{ background: "linear-gradient(180deg,#0b1c24,transparent 60%)", mixBlendMode: "soft-light", opacity: 0.6 * k }} />
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, transparent 40%, #000 120%)", mixBlendMode: "multiply", opacity: 0.5 * k }} />
      </>
    );
  }
  if (grade === "teal-orange") {
    return (
      <>
        {/* teal/cyan into the shadows */}
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 88%, #00424f 0%, transparent 62%)", mixBlendMode: "multiply", opacity: 0.85 * k }} />
        <AbsoluteFill style={{ background: "linear-gradient(0deg,#003a47 0%, transparent 48%)", mixBlendMode: "multiply", opacity: 0.55 * k }} />
        {/* warm orange into the highlights */}
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 30%, #ff7a1a 0%, transparent 50%)", mixBlendMode: "soft-light", opacity: 0.95 * k }} />
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 30%, #ff8a3a 0%, transparent 42%)", mixBlendMode: "screen", opacity: 0.28 * k }} />
        {/* contrast crush */}
        <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.07) 0%, transparent 50%, rgba(0,0,0,0.45) 112%)", mixBlendMode: "overlay", opacity: 0.8 * k }} />
      </>
    );
  }
  // neon (brand look): deepen edges + cyan lift + punch
  return (
    <>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 40%, transparent 38%, #00121a 110%)", mixBlendMode: "multiply", opacity: 0.6 * k }} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 35%, ${accent}33 0%, transparent 52%)`, mixBlendMode: "screen", opacity: 0.5 * k }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.06) 0%, transparent 55%, rgba(0,0,0,0.4) 115%)", mixBlendMode: "overlay", opacity: 0.65 * k }} />
    </>
  );
};

/** A drifting warm light leak (screen blend). */
const LightLeak: React.FC<{ frame: number; durationInFrames: number; accent: string }> = ({ frame, durationInFrames, accent }) => {
  const o = interpolate(frame, [18, 44, durationInFrames - 24, durationInFrames], [0, 0.55, 0.45, 0.18], clamp);
  const x = interpolate(frame, [0, durationInFrames], [-25, 45], clamp);
  return (
    <AbsoluteFill style={{ opacity: o, mixBlendMode: "screen", pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: `${x}%`,
          top: "-12%",
          width: "62%",
          height: "124%",
          transform: "rotate(-12deg)",
          background: `radial-gradient(ellipse at 35% 50%, #ff8a3a 0%, ${accent}55 32%, transparent 70%)`,
          filter: "blur(64px)",
        }}
      />
    </AbsoluteFill>
  );
};

/** A drifting, blurred glow orb. */
const Orb: React.FC<{ color: string; x: number; y: number; size: number; o: number }> = ({
  color,
  x,
  y,
  size,
  o,
}) => (
  <div
    style={{
      position: "absolute",
      left: `${x}%`,
      top: `${y}%`,
      width: size,
      height: size,
      transform: "translate(-50%,-50%)",
      borderRadius: "50%",
      background: `radial-gradient(circle, ${color} 0%, transparent 65%)`,
      filter: "blur(40px)",
      opacity: o,
      mixBlendMode: "screen",
    }}
  />
);

/** Subtle neural node + trace field behind everything (broadcast tech feel). */
const NeuralField: React.FC<{ accent: string; accent2: string; frame: number; w: number; h: number }> = ({
  accent,
  accent2,
  frame,
  w,
  h,
}) => {
  const nodes = React.useMemo(() => {
    const n: { x: number; y: number; r: number; c: string; seed: number }[] = [];
    for (let i = 0; i < 22; i++) {
      n.push({
        x: random(`x${i}`) * 100,
        y: random(`y${i}`) * 100,
        r: 1.5 + random(`r${i}`) * 2.5,
        c: random(`c${i}`) > 0.5 ? accent : accent2,
        seed: i,
      });
    }
    return n;
  }, [accent, accent2]);

  const appear = interpolate(frame, [0, 30], [0, 0.5], clamp);
  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ position: "absolute", inset: 0, opacity: appear }}
    >
      {nodes.map((a, i) =>
        nodes.slice(i + 1).map((b, j) => {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d > 22) return null;
          const pulse = 0.04 + 0.05 * (0.5 + 0.5 * Math.sin(frame / 14 + i + j));
          return (
            <line
              key={`l${i}-${j}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={accent}
              strokeWidth={0.12}
              opacity={pulse}
              vectorEffect="non-scaling-stroke"
            />
          );
        }),
      )}
      {nodes.map((nd, i) => {
        const tw = 0.5 + 0.5 * Math.sin(frame / 10 + nd.seed * 1.7);
        return <circle key={`n${i}`} cx={nd.x} cy={nd.y} r={nd.r / 8} fill={nd.c} opacity={0.25 + 0.5 * tw} />;
      })}
    </svg>
  );
};

export const BrandIntro: React.FC<IntroProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const S = height / 1080; // scale factor vs the landscape reference

  // Resolve every look from the style preset; explicit props override.
  const style = props.style ?? "neural";
  const preset = STYLE_PRESETS[style] ?? STYLE_PRESETS.neural;
  const title = props.title;
  const subtitle = props.subtitle ?? "";
  const logoSrc = props.logoSrc ?? staticFile("logo.png");
  const accent = props.accent ?? preset.accent;
  const accent2 = props.accent2 ?? preset.accent2;
  const bg = props.bg ?? preset.bg;
  const grade = props.grade ?? preset.grade;
  const gradeStrength = props.gradeStrength ?? preset.gradeStrength;
  const titleStyle = props.titleStyle ?? preset.titleStyle;
  const titleTracking = props.titleTracking ?? 0;
  const lightLeak = props.lightLeak ?? preset.lightLeak;
  const showNeuralField = props.showNeuralField ?? preset.showNeuralField;

  // ---- background motion ----
  const orbDrift = interpolate(frame, [0, durationInFrames], [0, 1], clamp);
  const bgRise = interpolate(frame, [0, 35], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

  // ---- logo reveal ----
  const logoSpring = spring({ frame: frame - 16, fps, config: { damping: 18, mass: 0.9, stiffness: 120 } });
  const logoScale = interpolate(logoSpring, [0, 1], [0.62, 1]);
  const logoOpacity = interpolate(frame, [16, 34], [0, 1], clamp);
  const flash = interpolate(frame, [28, 34, 46], [0, 0.55, 0], clamp);

  // ---- light sweep over logo ----
  const sweepX = interpolate(frame, [40, 74], [-140, 140], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const sweepO = interpolate(frame, [40, 50, 70, 74], [0, 0.7, 0.7, 0], clamp);

  // ---- title (per-character blur reveal) ----
  const baseSize = Math.min(width, height);
  const tCfg =
    titleStyle === "spread"
      ? { size: baseSize * 0.1, weight: 400, spacing: 0.28, upper: true }
      : titleStyle === "minimal"
        ? { size: baseSize * 0.12, weight: 600, spacing: 0.02, upper: false }
        : { size: baseSize * 0.165, weight: 700, spacing: -0.012, upper: false };
  const titleLetterSpacing = (titleTracking && titleTracking > 0 ? titleTracking : tCfg.spacing) * tCfg.size;
  const titleChars = Array.from(tCfg.upper ? title.toUpperCase() : title);

  // ---- subtitle + underline ----
  const subO = interpolate(frame, [92, 112], [0, 1], clamp);
  const subSpacing = interpolate(frame, [92, 130], [18, 7], { ...clamp, easing: Easing.out(Easing.cubic) });
  const ruleScale = interpolate(frame, [98, 128], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });

  // ---- final breathing glow ----
  const breath = 0.5 + 0.5 * Math.sin(frame / 18);
  const glowPulse = interpolate(frame, [130, durationInFrames], [1, 1.12], clamp) * (0.92 + 0.08 * breath);

  return (
    <AbsoluteFill style={{ background: bg, overflow: "hidden", fontFamily: antonio.fontFamily }}>
      {/* structural navy vertical wash */}
      <AbsoluteFill
        style={{
          background: "linear-gradient(180deg, #0d2331 0%, #031018 55%, #020a10 100%)",
          opacity: 0.9 * bgRise,
        }}
      />

      {/* style-specific background */}
      {style === "stadium" ? (
        <StadiumBg accent={accent} accent2={accent2} />
      ) : style === "datagrid" ? (
        <DataGridBg accent={accent} accent2={accent2} />
      ) : style === "glass" ? (
        <GlassBg accent={accent} accent2={accent2} />
      ) : (
        <>
          <AbsoluteFill style={{ opacity: bgRise }}>
            <Orb color={accent} x={32 + orbDrift * 6} y={38 - orbDrift * 5} size={760 * S} o={0.5} />
            <Orb color={accent2} x={70 - orbDrift * 5} y={64 + orbDrift * 4} size={620 * S} o={0.32} />
          </AbsoluteFill>
          {showNeuralField ? <NeuralField accent={accent} accent2={accent2} frame={frame} w={width} h={height} /> : null}
        </>
      )}

      {lightLeak ? <LightLeak frame={frame} durationInFrames={durationInFrames} accent={accent} /> : null}

      {/* reveal flash */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 33%, ${accent} 0%, transparent 45%)`,
          opacity: flash,
          mixBlendMode: "screen",
        }}
      />

      {/* LOGO */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "33%",
          transform: `translate(-50%,-50%) scale(${logoScale})`,
          opacity: logoOpacity,
          filter: `drop-shadow(0 0 ${28 * S * glowPulse}px ${accent}) drop-shadow(0 0 ${70 * S * glowPulse}px ${accent}55)`,
        }}
      >
        {style === "glass" ? <GlassCard accent={accent} w={470 * S} h={370 * S} S={S} /> : null}
        <Img src={logoSrc} style={{ height: 300 * S, width: "auto", position: "relative" }} />
        {/* light sweep clipped to a band */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            borderRadius: 8,
            mixBlendMode: "screen",
            opacity: sweepO,
          }}
        >
          <div
            style={{
              position: "absolute",
              top: "-20%",
              left: `${sweepX}%`,
              width: "40%",
              height: "140%",
              transform: "rotate(18deg)",
              background: `linear-gradient(90deg, transparent, ${"#ecfbff"}, transparent)`,
              filter: "blur(6px)",
            }}
          />
        </div>
        <LogoDecor style={style} accent={accent} accent2={accent2} frame={frame} S={S} />
      </div>

      {/* TITLE */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "58%",
          transform: "translate(-50%,-50%)",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "center",
          gap: 0,
          whiteSpace: "pre",
        }}
      >
        {titleChars.map((ch, i) => {
          const d = 54 + i * 4;
          const p = spring({ frame: frame - d, fps, config: { damping: 200 } });
          const o = interpolate(frame, [d, d + 12], [0, 1], clamp);
          const y = interpolate(p, [0, 1], [34 * S, 0]);
          const blur = interpolate(p, [0, 1], [16, 0]);
          return (
            <span
              key={i}
              style={{
                display: "inline-block",
                fontFamily: antonio.fontFamily,
                fontWeight: tCfg.weight,
                fontSize: tCfg.size,
                lineHeight: 1,
                letterSpacing: titleLetterSpacing,
                color: "#ecfbff",
                opacity: o,
                transform: `translateY(${y}px)`,
                filter: `blur(${blur}px)`,
                textShadow: `0 0 ${26 * S * glowPulse}px ${accent}, 0 0 ${60 * S}px ${accent}66`,
              }}
            >
              {ch}
            </span>
          );
        })}
      </div>

      {/* SUBTITLE + underline rule */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "71%",
          transform: "translate(-50%,-50%)",
          textAlign: "center",
          opacity: subO,
        }}
      >
        <div
          style={{
            fontFamily: mono.fontFamily,
            fontWeight: 500,
            fontSize: Math.min(width, height) * 0.026,
            letterSpacing: subSpacing,
            color: "#ecfbff",
            textTransform: "uppercase",
            textShadow: `0 0 ${10 * S}px ${accent}88`,
          }}
        >
          {subtitle}
        </div>
        <div
          style={{
            marginTop: 14 * S,
            height: 2,
            width: "100%",
            background: `linear-gradient(90deg, transparent, ${accent2}, transparent)`,
            transform: `scaleX(${ruleScale})`,
            boxShadow: `0 0 ${12 * S}px ${accent2}`,
          }}
        />
      </div>

      {/* cinematic color grade */}
      <GradeOverlay grade={grade} accent={accent} strength={gradeStrength} />

      {/* vignette */}
      <AbsoluteFill
        style={{
          background: "radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(0,0,0,0.55) 100%)",
          pointerEvents: "none",
        }}
      />

      {/* fine grain */}
      <AbsoluteFill style={{ opacity: 0.06, mixBlendMode: "overlay", pointerEvents: "none" }}>
        <svg width={width} height={height}>
          <filter id="grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          </filter>
          <rect width="100%" height="100%" filter="url(#grain)" />
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
