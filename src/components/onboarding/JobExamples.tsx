"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Clock3, Coins, Pause, Play } from "lucide-react";
import garden from "./photos/garten.jpg";
import phone from "./photos/handy.jpg";
import walk from "./photos/hund.jpg";

// Same three illustrative examples as the public JobBridge homepage, independent of live offers.
const examples = [
  { photo: garden, art: "garden", category: "Gartenarbeit", title: "Pflanzen gießen", hourly: 14, minutes: 30 },
  { photo: phone, art: "it_help", category: "IT-Hilfe", title: "Handy einrichten", hourly: 18, minutes: 60 },
  { photo: walk, art: "pets", category: "Haustierbetreuung", title: "Mit dem Hund raus", hourly: 12, minutes: 30 },
];

// Keep the narrow entry static. Only load the remaining photos if the card fits.
const galleryQuery = "(min-width: 1100px) and (min-height: 700px) and (min-aspect-ratio: 11/10)";
const reducedQuery = "(prefers-reduced-motion: reduce)";

function subscribeToLayout(callback: () => void) {
  const queries = [galleryQuery, reducedQuery].map(query => window.matchMedia(query));
  queries.forEach(query => query.addEventListener("change", callback));
  return () => queries.forEach(query => query.removeEventListener("change", callback));
}

function galleryMode() {
  if (!window.matchMedia(galleryQuery).matches) return "still";
  return window.matchMedia(reducedQuery).matches ? "manual" : "auto";
}

export function JobExamples({ entry, helpOpen }: { entry: boolean; helpOpen: boolean }) {
  const mode = useSyncExternalStore(subscribeToLayout, galleryMode, () => "still");
  const interactive = entry && mode !== "still";
  const [selected, setSelected] = useState(0);
  const index = mode === "still" ? 0 : selected;
  const [paused, setPaused] = useState(false);
  const reduced = mode === "manual";
  const touch = useRef<number | null>(null);
  const reading = useRef(false);

  useEffect(() => {
    if (!interactive || reduced || paused || helpOpen) {
      reading.current = false;
      touch.current = null;
      return;
    }
    const timer = window.setInterval(() => {
      if (document.hidden || touch.current !== null || reading.current) return;
      setSelected(current => (current + 1) % examples.length);
    }, 7600);
    return () => window.clearInterval(timer);
  }, [interactive, paused, reduced, helpOpen]);

  function select(next: number) {
    setSelected((next + examples.length) % examples.length);
    setPaused(true);
  }

  return (
    <aside className="onboarding-scene" aria-label="Beispieljobs" aria-hidden={!interactive}
      onTouchStart={event => {
        touch.current = interactive && event.touches.length === 1 ? event.touches[0].clientX : null;
      }}
      onTouchCancel={() => { touch.current = null; }}
      onTouchEnd={event => {
        const start = touch.current;
        touch.current = null;
        if (start === null) return;
        const distance = start - event.changedTouches[0].clientX;
        if (Math.abs(distance) > 48) select(index + Math.sign(distance));
      }}>
      <div className="onboarding-photos">
        {examples.map((job, i) => (interactive || index === i) && (
          <Image key={job.art} src={job.photo} alt="" fill className="onboarding-photo"
            data-job={job.art} data-active={index === i} placeholder="blur"
            sizes="(max-width: 800px) 100vw, (max-aspect-ratio: 1/1) 100vw, 75vw"
            loading={i === 0 && entry ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "low"} />
        ))}
      </div>
      {interactive && <>
        <div className="onboarding-examples" data-job={examples[index].art}
          aria-live={paused || reduced ? "polite" : "off"} aria-atomic="true"
          onPointerEnter={event => { reading.current = event.pointerType === "mouse"; }}
          onPointerLeave={() => { reading.current = false; }}>
          {examples.map((job, i) => (
            <div className="onboarding-example" key={job.art} aria-hidden={i !== index}>
              <div>
                <span>{job.category}</span>
                <strong>{job.title}</strong>
                <div className="onboarding-example-facts">
                  <span><Coins aria-hidden="true" />{job.hourly} € / Std.</span>
                  <span><Clock3 aria-hidden="true" />{job.minutes} Min.</span>
                </div>
              </div>
              <Image src={`/media/onboarding/illustrations/${job.art}.svg`} width={120} height={112} alt="" />
            </div>
          ))}
        </div>
        <div role="group" aria-label="Beispieljob wechseln" className="onboarding-pagination"
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const next = (index + (event.key === "ArrowRight" ? 1 : -1) + examples.length) % examples.length;
            select(next);
            event.currentTarget.querySelectorAll("button")[next].focus({ preventScroll: true });
          }}>
          {examples.map((job, i) => (
            <button type="button" key={job.art} aria-label={`Beispieljob „${job.title}“ anzeigen`}
              aria-current={index === i} onClick={() => select(i)}><span /></button>
          ))}
          {!reduced && <button type="button" aria-label={paused ? "Bildwechsel starten" : "Bildwechsel pausieren"}
            onClick={() => setPaused(current => !current)}>
            {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          </button>}
        </div>
      </>}
    </aside>
  );
}
