import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

export function useScrollStory(root) {
  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          desktop: "(min-width: 981px) and (min-height: 640px)",
        },
        ({ conditions }) => {
          if (!conditions.motion) return;
          const find = gsap.utils.selector(root);
          const one = (selector) => find(selector)[0];
          const hero = one(".hero"),
            domain = one(".domain-story");
          const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
          intro
            .from(find(".headline-line > b"), {
              yPercent: 108,
              rotate: 3,
              transformOrigin: "left bottom",
              stagger: 0.105,
              duration: 0.86,
            })
            .from(
              find(".intro .lede,.intro .hero-actions"),
              { opacity: 0, y: 18, stagger: 0.08, duration: 0.55 },
              0.32,
            )
            .from(one(".sphere"), { scale: 0.78, opacity: 0, duration: 1.2 }, 0)
            .from(one(".orbits"), { opacity: 0, duration: 1.4 }, 0.05)
            .from(
              find(".packet"),
              {
                y: 16,
                opacity: 0,
                stagger: 0.09,
                duration: 0.5,
                clearProps: "transform,opacity",
              },
              0.45,
            );
          const exit = {
            trigger: hero,
            start: "top top",
            end: "bottom top",
            scrub: 0.5,
          };
          gsap.to(one(".atlas"), {
            yPercent: conditions.desktop ? 15 : 6,
            scale: 1.08,
            ease: "none",
            scrollTrigger: exit,
          });
          gsap.to(one(".orbits"), {
            rotation: 20,
            ease: "none",
            scrollTrigger: exit,
          });
          gsap.to(one(".streaks"), {
            xPercent: -12,
            yPercent: 12,
            ease: "none",
            scrollTrigger: exit,
          });
          gsap.to(one(".ticker-track"), {
            xPercent: -38,
            ease: "none",
            scrollTrigger: {
              trigger: one(".ticker"),
              start: "top bottom",
              end: "bottom top",
              scrub: 0.45,
            },
          });
          const quote = one(".reading");
          gsap.from(find(".reading .word"), {
            opacity: 0.1,
            stagger: 0.12,
            duration: 0.5,
            ease: "none",
            scrollTrigger: {
              trigger: quote,
              start: "top 90%",
              end: "bottom 62%",
              scrub: 0.18,
            },
          });
          if (conditions.desktop) {
            ScrollTrigger.create({
              trigger: one(".domain-copy"),
              pin: true,
              pinSpacing: false,
              start: "top 22%",
              endTrigger: domain,
              end: "bottom 78%",
              invalidateOnRefresh: true,
            });
          }
          gsap.from(one(".glyph-compare"), {
            clipPath: "inset(0 100% 0 0)",
            ease: "none",
            scrollTrigger: {
              trigger: domain,
              start: "top 86%",
              end: "top 51%",
              scrub: 0.25,
            },
          });
          for (const el of find("#demo,.invite h2,.invite button")) {
            gsap.from(el, {
              y: 30,
              opacity: 0.3,
              duration: 0.65,
              ease: "power2.out",
              scrollTrigger: {
                trigger: el,
                start: "top 94%",
                end: "bottom 3%",
                toggleActions: "restart none restart none",
              },
            });
          }
          let frame = 0;
          const observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => ScrollTrigger.refresh());
          });
          observer.observe(one(".journey"));
          return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
          };
        },
        root,
      );
      return () => media.revert();
    },
    { scope: root },
  );
}
