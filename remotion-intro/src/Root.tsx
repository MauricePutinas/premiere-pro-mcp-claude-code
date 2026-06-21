import React from "react";
import { Composition } from "remotion";
import { BrandIntro, brandIntroDefaults, IntroProps } from "./BrandIntro";
import { LightLeakLoop, GrainLoop } from "./OverlayLoops";

const FPS = 30;

const calcDur = ({ props }: { props: IntroProps }) => ({
  durationInFrames: props.durationInFrames ?? 180,
});

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="BrandIntroLandscape"
        component={BrandIntro}
        durationInFrames={180}
        fps={FPS}
        width={1920}
        height={1080}
        defaultProps={brandIntroDefaults}
        calculateMetadata={calcDur}
      />
      <Composition
        id="BrandIntroPortrait"
        component={BrandIntro}
        durationInFrames={180}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={brandIntroDefaults}
        calculateMetadata={calcDur}
      />
      <Composition
        id="BrandIntroSquare"
        component={BrandIntro}
        durationInFrames={180}
        fps={FPS}
        width={1080}
        height={1080}
        defaultProps={brandIntroDefaults}
        calculateMetadata={calcDur}
      />
      <Composition id="LightLeakLoop" component={LightLeakLoop} durationInFrames={90} fps={FPS} width={1920} height={1080} />
      <Composition id="GrainLoop" component={GrainLoop} durationInFrames={60} fps={FPS} width={1920} height={1080} />
    </>
  );
};
