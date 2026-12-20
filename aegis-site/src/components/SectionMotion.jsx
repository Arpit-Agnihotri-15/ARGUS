import { useEffect, useRef } from "react";

// Animate headings on re-entry while leaving controls and live data stationary.
export function SectionMotion({ children, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const animations = new Map();
    let observer;
    function setup() {
      observer?.disconnect();
      for (const anim of animations.values()) anim.cancel();
      animations.clear();
      if (
        mq.matches ||
        !window.IntersectionObserver ||
        !Element.prototype.animate
      )
        return;
      observer = new IntersectionObserver(
        (entries) => {
          for (const {
            target,
            isIntersecting,
            boundingClientRect,
          } of entries) {
            if (!isIntersecting) continue;
            const direction = boundingClientRect.top < 0 ? -1 : 1;
            const nodes = target.querySelectorAll("[data-line]");
            const from = target.dataset.enter === "right" ? 24 : -24;
            (nodes.length ? [...nodes] : [target]).forEach((el, i) => {
              animations.get(el)?.cancel();
              const anim = el.animate(
                [
                  {
                    opacity: 0.22,
                    transform: nodes.length
                      ? "translateY(" + direction * 68 + "%)"
                      : "translate(" +
                        from * direction +
                        "px, " +
                        direction * 14 +
                        "px)",
                  },
                  { opacity: 1, transform: "none" },
                ],
                {
                  duration: 650,
                  delay: i * 90,
                  fill: "backwards",
                  easing: "cubic-bezier(.18,.72,.18,1)",
                },
              );
              animations.set(el, anim);
              anim.onfinish = () => animations.delete(el);
            });
          }
        },
        { rootMargin: "-4% 0px -4% 0px" },
      );
      ref.current
        .querySelectorAll("[data-enter]")
        .forEach((el) => observer.observe(el));
    }
    setup();
    mq.addEventListener("change", setup);
    return () => {
      observer?.disconnect();
      for (const a of animations.values()) a.cancel();
      mq.removeEventListener("change", setup);
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

export function Signal({ active }) {
  return (
    <svg
      className="signal"
      viewBox="0 0 360 142"
      fill="none"
      aria-hidden="true"
    >
      {Array.from({ length: 22 }, (_, i) => (
        <path
          key={i}
          stroke="currentColor"
          opacity={0.19 + i * 0.032}
          d={
            "M0 " +
            (66 + i * 1.8) +
            " C 96 " +
            (60 - i * 5) +
            " 100 " +
            (222 - i * 5) +
            " 175 69 S 269 " +
            (-32 + i * 11) +
            " 360 " +
            (76 - i * 1.5)
          }
        />
      ))}
      <circle
        cx={48 + active * 88}
        cy={[60, 94, 53, 76][active]}
        r="6"
        fill="currentColor"
      />
    </svg>
  );
}
