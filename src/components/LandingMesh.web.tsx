import { useEffect, useRef } from 'react';

export default function LandingMesh() {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = backdrop.current;
    if (!element) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const update = () => {
      frame = 0;
      const { top, height } = element.getBoundingClientRect();
      if (!height) return;
      const progress = Math.max(0, Math.min(1, (-top / height - 0.08) / 0.52));
      element.style.setProperty(
        '--photo-mix',
        String(motion.matches ? Number(progress >= 0.5) : progress),
      );
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    motion.addEventListener('change', schedule);
    return () => {
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      motion.removeEventListener('change', schedule);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={backdrop} aria-hidden="true" className="jello-mesh">
      <style>{`
        @font-face {
          font-family: 'Instrument Serif';
          src: url('/landing/InstrumentSerif-Regular.ttf') format('truetype');
          font-display: swap;
        }
        .jello-mesh {
          position: absolute;
          inset: 0;
          pointer-events: none;
          isolation: isolate;
          background: #173c44 url('/landing/crumpled-portrait.jpg') center 46% / cover no-repeat;
        }
        .jello-mesh::before {
          content: '';
          position: absolute;
          inset: 0;
          background: url('/landing/crumpled-closeup.jpg') center 54% / cover no-repeat;
          opacity: var(--photo-mix, 0);
        }
        [data-testid="jello-hero"]::after {
          content: '';
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: linear-gradient(#101e2954, transparent 52%, #131e204d);
        }
        [data-testid="jello-hero"] {
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: max(690px, 100svh);
          padding: 102px 18px 46px;
          gap: 22px;
        }
        [data-testid="jello-hero-copy"], [data-testid="jello-photo-stage"] {
          width: 100%;
          min-height: 0;
          padding: 0;
          margin: 0;
          align-items: center;
        }
        [data-testid="jello-hero-download"] {
          position: relative;
          margin-top: 24px;
          color: #FFFFFF;
          background: linear-gradient(158deg, #ffffff49, #ffffff14 48%, #bfe9ed2b), #18303769;
          border: 1px solid #fff8;
          box-shadow: inset 0 1px 1px #fffd, inset 0 -2px 5px #c4f0ff40, 0 8px 24px #101a2170;
          -webkit-backdrop-filter: blur(13px) saturate(160%);
          backdrop-filter: blur(13px) saturate(160%);
          text-shadow: 0 1px 5px #101a21b0;
          animation: jello-download-float 2.4s ease-in-out .2s 2;
          transition: box-shadow .2s ease, filter .2s ease;
        }
        [data-testid="jello-hero-download"]:hover {
          filter: brightness(1.15);
          box-shadow: inset 0 1px 2px #fff, inset 0 -2px 6px #c4f0ff55, 0 10px 28px #101a2180;
        }
        [data-testid="jello-hero-download"]:focus-visible {
          animation: none;
          outline: 2px solid #2B2533;
          outline-offset: 4px;
        }
        @keyframes jello-download-float {
          0%, 100% { transform: translateY(0); }
          48% { transform: translateY(-7px); }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-testid="jello-hero-download"] { animation: none; transition: none; }
        }
        [data-testid="jello-vintage-title"] {
          font-family: system-ui, sans-serif;
          font-weight: 400;
          font-size: clamp(55px, 8vw, 112px);
          letter-spacing: -.035em;
          line-height: .87;
          color: #FFFFFF;
          text-align: center;
          text-shadow: 0 2px 24px #10242a55;
          animation: jello-title-arrive 1.15s cubic-bezier(.2,.75,.3,1) both;
        }
        @keyframes jello-title-arrive {
          from { opacity: 0; transform: translateY(16px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-testid="jello-vintage-title"] { animation: none; }
        }
        [data-testid="jello-print-left"], [data-testid="jello-print-right"] {
          position: absolute;
          width: clamp(106px, 13vw, 175px);
          aspect-ratio: .85;
          border: 8px solid #2B2533;
          border-bottom-width: 22px;
          box-shadow: 0 14px 25px #19171D36;
          pointer-events: none;
        }
        [data-testid="jello-print-left"] {
          top: 16%;
          left: 0;
          transform: rotate(-13deg);
        }
        [data-testid="jello-print-right"] {
          bottom: 16%;
          right: 0;
          transform: rotate(12deg);
        }
        [data-testid="jello-nav"] {
          position: sticky;
          top: 0;
          z-index: 5;
          height: 70px;
          margin-bottom: -70px;
          padding-inline: clamp(12px, 4vw, 64px);
          background: transparent;
          border: 0;
        }
        [data-testid="jello-nav-links"] { gap: clamp(4px, 1vw, 10px); }
        [data-testid="jello-nav-links"] a {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          padding: 0 clamp(8px, 1.2vw, 18px);
          border: 1px solid #fff5;
          border-radius: 999px;
          color: #FFFFFF;
          background: #18292b94;
          backdrop-filter: blur(16px) saturate(140%);
          -webkit-backdrop-filter: blur(16px) saturate(140%);
          box-shadow: inset 0 1px 0 #fff3;
          font-size: clamp(9px, 1.3vw, 12px);
          white-space: nowrap;
        }
        [data-testid="jello-nav-links"] a:first-child {
          color: #FFFFFF;
          background: #2B2533e8;
        }
        [data-testid="jello-nav-links"] a:focus-visible {
          outline: 2px solid white;
          outline-offset: 3px;
        }
        #how-it-works, #get-jello { scroll-margin-top: 78px; }
        @media (max-width: 440px) {
          [data-testid="jello-brand"], [data-testid="jello-brand"] > div { width: 64px; }
        }
        [data-testid="jello-phone"] {
          height: auto;
          padding: 14px;
          width: min(285px, 86vw);
          background: linear-gradient(145deg, #ffffff30, #17252720 45%, #2B25331c);
          backdrop-filter: blur(9px) saturate(145%);
          -webkit-backdrop-filter: blur(9px) saturate(145%);
          border: 1px solid #fff9;
          box-shadow: inset 1px 1px 1px #fff9, inset -1px -1px 3px #ffffff40, 0 24px 60px #19171D5c;
          transform: none;
        }
        [data-testid="jello-status"] > div,
        [data-testid="jello-phone-caption"] > div:first-child > div {
          color: #FFFFFF;
          text-shadow: 0 1px 4px #19171D;
        }
        [data-testid="jello-status"] {
          height: 34px;
          justify-content: space-between;
          margin-bottom: 10px;
        }
        [data-testid="jello-island"] {
          width: 72px;
          height: 19px;
          border-radius: 100px;
          background: #292438;
        }
        [data-testid="jello-reveal"] {
          flex: none;
          aspect-ratio: 1.16;
          border-color: #ffffffa0;
        }
        [data-testid="jello-app-grid"] {
          flex-direction: row;
          justify-content: space-between;
          padding: 12px;
          border-radius: 24px;
          background: #ffffff1a;
          border: 1px solid #ffffff50;
        }
        [data-testid="jello-app-grid"] > div {
          display: grid;
          place-items: center;
          width: 38px;
          height: 38px;
          border-radius: 12px;
          color: #FFFFFF;
          background: #2B253348;
          box-shadow: inset 0 1px 0 #fff6;
          text-shadow: 0 1px 3px #19171D;
          font-size: 20px;
        }
        [data-testid="jello-app-grid"] > :nth-child(even) {
          background: #2B253338;
        }
        [data-testid="jello-reveal"]:focus-visible {
          outline: 3px solid #392b78;
          outline-offset: 3px;
        }
        #how-it-works, [data-testid="jello-steps"], [data-testid="jello-private-section"], #get-jello {
          color: #FFFFFF;
          background-color: #183237;
          background-position: center;
          background-size: cover;
        }
        #how-it-works, [data-testid="jello-steps"] {
          background-image: linear-gradient(#19171Dc4, #19171Da8), url('/landing/matte-dance.jpg');
        }
        #how-it-works {
          align-items: center;
          flex-direction: column;
          text-align: center;
          gap: 20px;
          padding: 90px 22px 44px;
          background-position: center 26%;
        }
        #how-it-works > div { width: min(100%, 590px); }
        [data-testid="jello-section-title"] {
          width: auto;
          font-family: system-ui, sans-serif;
          font-weight: 400;
          letter-spacing: -.025em;
          line-height: 1.04;
          color: #FFFFFF;
        }
        #how-it-works [data-testid="jello-section-title"] { font-size: clamp(56px, 7vw, 92px); }
        #how-it-works > div > div,
        [data-testid="jello-steps"] > div > div,
        [data-testid="jello-private-section"] div,
        [data-testid="jello-private-section"] a { color: #FFFFFF; }
        [data-testid="jello-steps"] {
          flex-direction: column;
          align-items: center;
          border: 0;
          padding: 35px 22px 100px;
          gap: 24px;
        }
        [data-testid="jello-steps"] > div {
          flex: none;
          width: min(100%, 370px);
          min-height: 0;
          padding: 22px 12px;
          align-items: center;
          text-align: center;
          border: 0;
        }
        [data-testid="jello-steps"] > div:nth-child(odd) { transform: translateX(-28%); }
        [data-testid="jello-steps"] > div:nth-child(even) { transform: translateX(28%); }
        [data-testid="jello-steps"] [data-testid="jello-section-title"] { font-size: 46px; }
        [data-testid="jello-steps"] [data-testid="jello-step-number"] {
          width: 32px;
          line-height: 32px;
          border: 1px solid #2B25337a;
          border-radius: 50%;
          margin-bottom: 10px;
        }
        [data-testid="jello-step-print"] {
          margin-top: 24px;
          border: 5px solid #2B2533;
          box-shadow: 0 12px 24px #121b20a3;
          transform: rotate(-5deg);
        }
        [data-testid="jello-steps"] > div:nth-child(even) [data-testid="jello-step-print"] { transform: rotate(5deg); }
        [data-testid="jello-private-section"] {
          justify-content: center;
          text-align: center;
          background-image: linear-gradient(#201c1bc4, #201c1bc9), url('/landing/matte-smile.jpg');
          background-position: center 65%;
        }
        [data-testid="jello-private-section"] > div { width: min(100%, 560px); }
        #get-jello {
          background-image: linear-gradient(#19171Da8, #19171Dc9), url('/landing/matte-outdoors.jpg');
          background-position: center 70%;
        }
        [data-testid="jello-photo-footer"] {
          background: linear-gradient(#19171Da8, #19171De6), url('/landing/matte-holiday.jpg') center 36% / cover no-repeat;
        }
        @media (max-width: 779px) {
          [data-testid="jello-print-left"], [data-testid="jello-print-right"] {
            display: none;
          }
          [data-testid="jello-steps"] > div:nth-child(n) { transform: none; }
        }
      `}</style>
    </div>
  );
}
