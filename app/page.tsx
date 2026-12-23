import Link from "next/link";
import {
  ArrowRight,
  Check,
  Clock,
  FileAudio,
  Headphones,
  Layers,
  Music,
  ShieldCheck,
  Upload,
  WandSparkles,
} from "lucide-react";
import { SEPARATION_MODES, STEMS, SUPPORTED_FORMATS } from "@/lib/stems";

const HOW_IT_WORKS = [
  {
    icon: Upload,
    title: "1. Upload a track",
    text: "Drop an audio file or browse for one. We check the format before anything is submitted.",
  },
  {
    icon: Layers,
    title: "2. Choose what to separate",
    text: "Pick two-stem or four-stem. Only the modes the deployed model supports are shown.",
  },
  {
    icon: Clock,
    title: "3. Wait for the job",
    text: "Separation runs as a background job. You see its true state — queued, processing, completed or failed — never a made-up percentage.",
  },
  {
    icon: Headphones,
    title: "4. Listen and download",
    text: "Play each stem, then download the ones you need, or all of them as a ZIP.",
  },
];

const NOT_IN_MVP = [
  "A full multitrack editor or DAW",
  "Real-time live input separation",
  "AI mastering, voice cloning or music generation",
  "Unlimited processing or unlimited retention",
  "Team collaboration, public sharing and a developer API",
];

export default function Home() {
  return (
    <div>
      {/* Hero */}
      <section className="border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <p className="text-sm font-medium text-vocals">
            AI audio processing
          </p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Take a finished track apart, stem by stem.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">
            Upload a song, separate it into vocals, drums, bass and more,
            then listen to each part and download what you need. Built for
            producers, DJs, singers and learners who need the parts of a
            recording they do not have as a multitrack.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/workspace"
              className="inline-flex items-center gap-2 rounded-md bg-text px-5 py-3 font-medium text-background transition-colors hover:bg-white"
            >
              Open workspace
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="#how-it-works"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-5 py-3 font-medium text-text transition-colors hover:bg-surface-raised"
            >
              How it works
            </Link>
          </div>
          <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted">
            The workspace, sign-in, job flow and payments code are built.
            They only process audio on a deployment where Supabase, storage,
            the separation worker and Paystack have been configured — until
            then the workspace says plainly that it is not connected.
          </p>
        </div>
      </section>

      {/* What you get */}
      <section className="border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">
            What separation gives you
          </h2>
          <p className="mt-2 max-w-2xl text-muted">
            Each stem is a separate audio file from the same track. The
            quality depends on the source material — separation is not
            perfect isolation, and we do not claim otherwise.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              ["vocals", "drums", "bass", "other"] as const
            ).map((stemId) => {
              const stem = STEMS[stemId];
              return (
                <article
                  key={stem.id}
                  className="rounded-xl border border-border bg-surface p-5"
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full ${stem.dotClass}`}
                    aria-hidden="true"
                  />
                  <h3 className="mt-3 font-semibold">{stem.label}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    {stem.description}
                  </p>
                </article>
              );
            })}
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {SEPARATION_MODES.map((mode) => (
              <article
                key={mode.id}
                className="rounded-xl border border-border bg-surface p-5"
              >
                <div className="flex items-center gap-2">
                  <Music className="h-4 w-4 text-muted" aria-hidden="true" />
                  <h3 className="font-semibold">{mode.label} separation</h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {mode.description}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {mode.stems.map((stemId) => (
                    <span
                      key={stemId}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-2.5 py-1 text-xs"
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${STEMS[stemId].dotClass}`}
                        aria-hidden="true"
                      />
                      {STEMS[stemId].label}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">
            How it works
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS.map((step) => (
              <article
                key={step.title}
                className="rounded-xl border border-border bg-surface p-5"
              >
                <step.icon
                  className="h-5 w-5 text-vocals"
                  aria-hidden="true"
                />
                <h3 className="mt-3 font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {step.text}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Formats and limits */}
      <section className="border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">
                Supported formats
              </h2>
              <p className="mt-2 text-muted">
                Candidate formats from the specification. Final support is
                confirmed by FFmpeg and model testing, and the server checks
                file content, not just the extension.
              </p>
              <ul className="mt-5 space-y-2">
                {SUPPORTED_FORMATS.map((format) => (
                  <li key={format.label} className="flex items-center gap-2 text-sm">
                    <FileAudio className="h-4 w-4 text-muted" aria-hidden="true" />
                    <span className="font-medium">{format.label}</span>
                    <span className="text-muted">
                      .{format.extensions.join(", .")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">
                Limits, honestly stated
              </h2>
              <p className="mt-2 leading-relaxed text-muted">
                Maximum file size and duration are not set yet. They will be
                set after model and storage benchmarking, and shown here
                before you upload. There is no unlimited processing and no
                unlimited retention.
              </p>
              <ul className="mt-5 space-y-2 text-sm">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-bass" aria-hidden="true" />
                  Uploads are stored privately, under non-guessable keys.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-bass" aria-hidden="true" />
                  Downloads use short-lived signed links, after an ownership check.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-bass" aria-hidden="true" />
                  Failed platform-side jobs release reserved credits exactly once.
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-bass" aria-hidden="true" />
                  Only upload audio you have the rights to process.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing — placeholder, no fixed prices (BRD 5) */}
      <section id="pricing" className="scroll-mt-20 border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">Pricing</h2>
          <p className="mt-2 max-w-2xl text-muted">
            Pricing is not published yet. The plan is a tightly limited free
            entry tier, one-off credit packs, and a subscription with a
            monthly allowance. Fixed prices will only be set after the cost
            per processed minute has been measured across representative file
            lengths, modes and hardware.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              {
                name: "Free entry",
                text: "A small trial allowance, set after cost benchmarking. For trying a first separation.",
              },
              {
                name: "Credit packs",
                text: "One-off purchases for occasional use. Credits are traceable to actual compute use.",
              },
              {
                name: "Subscription",
                text: "A recurring allowance with clear fair-use limits. Team accounts and API access come later, if at all.",
              },
            ].map((tier) => (
              <article
                key={tier.name}
                className="rounded-xl border border-border bg-surface p-5"
              >
                <h3 className="font-semibold">{tier.name}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {tier.text}
                </p>
                <p className="mt-3 text-sm font-medium text-muted">
                  Price: to be set
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Not in the MVP */}
      <section className="border-b border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <div className="flex items-start gap-3">
            <WandSparkles className="mt-1 h-5 w-5 shrink-0 text-other" aria-hidden="true" />
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">
                What Stemlysis is not, in the first release
              </h2>
              <ul className="mt-4 grid gap-2 text-muted sm:grid-cols-2">
                {NOT_IN_MVP.map((item) => (
                  <li key={item} className="text-sm leading-relaxed">
                    — {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-10">
            <Link
              href="/workspace"
              className="inline-flex items-center gap-2 rounded-md bg-text px-5 py-3 font-medium text-background transition-colors hover:bg-white"
            >
              Open workspace
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
