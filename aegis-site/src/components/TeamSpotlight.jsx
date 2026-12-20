import { useEffect, useRef, useState } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { TEAM_MEMBERS as people } from "../team";
gsap.registerPlugin(useGSAP, ScrollTrigger);

const hues = [164, 199, 265, 35, 336, 186];
function Signature({ index, name }) {
  const initials = name
    .split(" ")
    .map((s) => s[0])
    .join("");
  return (
    <div className="signature" aria-hidden="true">
      <svg
        viewBox="0 0 500 300"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <g className="orbit">
          {Array.from({ length: 34 }, (_, i) => (
            <ellipse
              key={i}
              cx="250"
              cy="150"
              rx={177 + i * 1.4}
              ry={69 + index * 6 + i * 0.85}
              stroke="currentColor"
              opacity={0.14 + i * 0.012}
              transform={"rotate(" + (i * (2 + index * 0.7) - 60) + " 250 150)"}
            />
          ))}
        </g>
        {[107, 133].map((radius, i) => (
          <g key={radius} className="orbit satellite">
            <circle
              cx="250"
              cy="150"
              r={radius}
              stroke="currentColor"
              opacity=".6"
              strokeDasharray="98 10 3 10"
            />
            <circle cx={250 + radius} cy="150" r="4" fill="currentColor" />
          </g>
        ))}
      </svg>
      <span>{initials}</span>
    </div>
  );
}
export function TeamSpotlight() {
  const [index, set] = useState(0);
  const root = useRef(null);
  const [paused, pause] = useState(false);
  const [visible, show] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      show(entry.isIntersecting),
    );
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const person = people[index];
  const move = (delta) =>
    set((i) => (i + delta + people.length) % people.length);
  useGSAP(
    () => {
      const mq = gsap.matchMedia();
      mq.add(
        "(prefers-reduced-motion: no-preference)",
        () => {
          gsap.from(".roster button", {
            x: 24,
            opacity: 0.3,
            stagger: 0.055,
            duration: 0.5,
            ease: "power3.out",
            clearProps: "transform,opacity",
            scrollTrigger: {
              trigger: ".roster",
              start: "top 96%",
              end: "bottom 3%",
              toggleActions: "restart none restart none",
            },
          });
        },
        root,
      );
      return () => mq.revert();
    },
    { scope: root },
  );
  useGSAP(
    () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from(".signature span", { scale: 0.86, opacity: 0, duration: 0.5 })
        .from(
          ".signature ellipse",
          {
            scale: 0.84,
            transformOrigin: "center",
            opacity: 0,
            duration: 0.65,
            stagger: 0.008,
          },
          0,
        )
        .from(
          ".person-copy > *",
          { y: 15, opacity: 0, duration: 0.42, stagger: 0.06 },
          0.05,
        );
    },
    { scope: root, dependencies: [index], revertOnUpdate: true },
  );
  return (
    <section
      id="team"
      ref={root}
      className="spotlight"
      data-orbit={visible && !paused ? "moving" : "still"}
      aria-labelledby="people-title"
      style={{ "--hue": hues[index] }}
    >
      <div className="spot-top">
        <h2 id="people-title">
          Meet the <em>team.</em>
        </h2>
        <div className="person-controls">
          <button aria-label="Previous team member" onClick={() => move(-1)}>
            ←
          </button>
          <span>
            {String(index + 1).padStart(2, "0")} /{" "}
            {String(people.length).padStart(2, "0")}
          </span>
          <button aria-label="Next team member" onClick={() => move(1)}>
            →
          </button>
        </div>
      </div>
      <div className="cast">
        <div className="person" id="member-profile">
          <div className="relative">
            <Signature index={index} name={person.name} />
            <button
              className="orbit-toggle control"
              onClick={() => pause(!paused)}
            >
              {paused ? "Resume rings" : "Pause rings"}
            </button>
          </div>
          <div className="person-copy" aria-live="polite" aria-atomic="true">
            <p>
              {person.role}
              <span className="mobile-domain"> · {person.domain}</span>
            </p>
            <h3>{person.name}</h3>
            <p>{person.bio}</p>
          </div>
        </div>
        <div
          className="roster grid-flow-dense"
          role="group"
          aria-label="Choose a team member"
        >
          {people.map((p, i) => (
            <button
              type="button"
              key={p.name}
              aria-pressed={i === index}
              aria-controls="member-profile"
              onClick={() => set(i)}
              onKeyDown={(e) => {
                if (
                  !["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(
                    e.key,
                  )
                )
                  return;
                e.preventDefault();
                const next =
                  (i +
                    (["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1) +
                    people.length) %
                  people.length;
                set(next);
                e.currentTarget.parentElement.children[next].focus();
              }}
            >
              <span>
                {p.name}
                <small>{p.domain}</small>
              </span>
              <b aria-hidden="true">↗</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
