import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

// Scope animation to this page and remove all triggers when it unmounts.
export function Landing({
  build,
  questions,
}: {
  build: () => void;
  questions: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const motion = gsap.matchMedia();
    motion.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        const scope = root.current!;
        const cover = scope.querySelector(".cover");
        gsap.from(".photograph h1", {
          y: 20,
          opacity: 0,
          duration: 0.7,
          ease: "power3.out",
        });
        gsap.from(".start-card", {
          y: 32,
          opacity: 0,
          duration: 0.65,
          delay: 0.12,
          ease: "power3.out",
        });
        gsap.to(".photograph img", {
          scale: 1.065,
          transformOrigin: "center",
          ease: "none",
          scrollTrigger: {
            trigger: cover,
            start: "top top",
            end: "bottom top",
            scrub: 0.6,
          },
        });
        for (const element of scope.querySelectorAll(
          "#features details,.bands > *",
        )) {
          gsap.from(element, {
            y: 30,
            opacity: 0,
            duration: 0.55,
            ease: "power2.out",
            scrollTrigger: { trigger: element, start: "top 96%", once: true },
          });
        }
      },
      root,
    );
    const resize = new ResizeObserver(() => ScrollTrigger.refresh());
    resize.observe(root.current!);
    return () => {
      resize.disconnect();
      motion.revert();
    };
  }, []);
  return (
    <main id="landing" ref={root}>
      <section className="cover relative bg-ink text-cream">
        <div className="photograph relative isolate overflow-hidden rounded-2xl">
          <Image
            unoptimized
            width={1900}
            height={828}
            priority
            src="/assets/resume-desk.png"
            alt="Printed product designer resume beside a laptop and pen"
          />
          <h1>
            Your experience,
            <br />
            shaped for the
            <br />
            role you want.
          </h1>
          <a className="scroll" href="#features">
            <span aria-hidden="true">↓</span> Explore Folio
          </a>
        </div>
        <article className="start-card flex flex-col items-start">
          <h2>Build your resume</h2>
          <p>
            Bring your resume, a job description, or both. Folio helps you put
            your most relevant work first and fine-tune each line.
          </p>
          <button className="outline-button" onClick={build}>
            Get started <span>↗</span>
          </button>
        </article>
      </section>
      <section id="features" aria-labelledby="featureTitle">
        <div className="feature-heading">
          <h2 id="featureTitle">What Folio does</h2>
          <a className="outline-button" href="#guide">
            How it works <span>↘</span>
          </a>
        </div>
        <details>
          <summary>Resume tailoring</summary>
          <p>
            Upload a PDF, DOCX or text file and add a job description. Folio
            brings the most relevant skills and projects forward while keeping
            your experience in your own words.
          </p>
        </details>
        <details>
          <summary>Job description matching</summary>
          <p>
            See the skills you already cover and the ones the employer asks for
            that your resume doesn’t mention. Check the match before you apply.
          </p>
        </details>
        <details>
          <summary>Line-by-line revisions</summary>
          <p>
            Ask for edits in chat. Compare each old line with its replacement,
            filter by section, or turn on Show changes to see the edits on the
            page.
          </p>
        </details>
        <details>
          <summary>PDF and resume analysis</summary>
          <p>
            Unlock your draft with a paid plan. Download a clean PDF to share
            with recruiters and a separate analysis to guide your next edit.
            Open saved drafts from your account menu.
          </p>
        </details>
      </section>
      <div className="bands">
        <section id="guide">
          <h2>How it works</h2>
          <ol>
            <li>Upload your resume or answer a few questions.</li>
            <li>Add a job description to see how your skills match.</li>
            <li>Unlock your draft, refine it in chat and download the PDF.</li>
          </ol>
        </section>
        <section className="scratch">
          <h2>No resume yet?</h2>
          <button
            className="outline-button"
            id="fromScratch"
            onClick={questions}
          >
            Start with questions <span>↗</span>
          </button>
        </section>
        <footer>
          <div className="foot-main">
            <Link className="wordmark" href="/">
              Folio
            </Link>
            <p>
              Resume
              <br />
              builder
            </p>
            <nav>
              <a href="#features">Features</a>
              <a href="#guide">How it works</a>
              <button onClick={build}>Build a resume ↗</button>
            </nav>
          </div>
          <div className="row flex items-center justify-between">
            <span>© 2026 Folio</span>
            <a href="#">Back to top ↑</a>
          </div>
        </footer>
      </div>
    </main>
  );
}
