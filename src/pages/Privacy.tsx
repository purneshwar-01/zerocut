import { Link } from "react-router-dom";
import LegalFooter from "@/components/LegalFooter";

const SUB_PROCESSORS: Array<[string, string, string]> = [
  ["Cloudflare", "Edge hosting, API routing, rate limiting & temporary B-Roll media cache", "Global Edge"],
  ["Supabase", "Encrypted Google Sign-In authentication & account/plan/credit database (RLS)", "Cloud (TLS + AES)"],
  ["Dodo Payments", "Merchant of Record — encrypted PCI-DSS checkout, VAT/GST/sales tax, invoices, cards & UPI", "Global / India"],
  ["Groq / Deepgram / Cloudflare Workers AI", "Transient speech-to-text transcription strictly for word timestamps", "Transient only"],
  ["Google Gemini / Groq / OpenRouter", "Transient AI edit planning, retake flags, motion & caption formatting", "Transient only"],
  ["Pexels / Pixabay", "Royalty-free stock B-Roll search & streaming", "Public media API"],
];

export default function Privacy() {
  return (
    <div className="min-h-screen bg-paper text-ink px-5 py-12">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-4 mb-8">
          <Link to="/" className="inline-flex items-center gap-2 font-display font-bold text-lg">
            <img src="/icon.svg" alt="ZeroCut" className="w-7 h-7" />
            Zero<span className="text-brand">Cut</span>
          </Link>
          <Link to="/" className="font-mono text-xs font-bold uppercase tracking-wider text-dune-600 hover:text-ink underline underline-offset-4">
            ← Back to Home
          </Link>
        </div>

        <article
          className="rounded-2xl border-2 border-[#171410] p-7 md:p-10 space-y-8 shadow-[6px_6px_0_0_#171410]"
          style={{ backgroundColor: "#faf7ee", color: "#171410" }}
        >
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#ff5a1f] mb-2">
              Legal · India DPDP Act &amp; Global / GDPR-Aligned
            </div>
            <h1 className="font-display font-extrabold text-3xl md:text-5xl tracking-tight">
              Privacy Policy
            </h1>
            <p className="text-sm text-[#5C5850] mt-2 font-mono">
              Last updated: December 29, 2026 · ZeroCut (https://zerocut.purneshwar-dev.workers.dev)
            </p>
          </div>

          {/* Local-First Video Architecture Highlight */}
          <div
            className="rounded-xl border-2 border-[#171410] p-5 space-y-1.5"
            style={{ backgroundColor: "#171410", color: "#faf7ee" }}
          >
            <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#43a55c]">
              Local-First Video Architecture
            </div>
            <p className="text-sm leading-relaxed text-[#faf7ee]">
              Your <strong>raw video files stay 100% inside your browser</strong> — processed
              directly on your device using WebCodecs, Canvas, and WebAssembly. ZeroCut{" "}
              <strong>never uploads, copies, or stores</strong> your raw footage or exported MP4s
              on ZeroCut servers.
            </p>
          </div>

          <section className="space-y-3 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              1. What Data We Collect &amp; Why (Data Minimization)
            </h2>
            <ul className="space-y-2 list-disc pl-5">
              <li>
                <strong>Account info (Google Sign-In):</strong> Name, email address, profile avatar
                URL, and unique user ID solely for authentication, plan tier, and credit balance tracking.
              </li>
              <li>
                <strong>Transient audio &amp; transcript chunks:</strong> When you run AI
                Auto-Edit, compact 16 kHz mono audio chunks (never your video) and resulting
                transcript text are sent temporarily to speech-to-text and LLM sub-processors
                strictly to generate timestamps, cuts, captions, B-Roll queries, and visual cues.
                ZeroCut does not permanently store your audio files.
              </li>
              <li>
                <strong>Billing metadata (via Dodo Payments):</strong> Plan tier, subscription
                status, renewal date, and invoice reference.{" "}
                <strong>
                  ZeroCut never collects, sees, or stores credit/debit card numbers, CVV, UPI PINs,
                  or bank credentials.
                </strong>
              </li>
              <li>
                <strong>Technical security &amp; rate-limit logs:</strong> Privacy-safe hashed IP
                metadata and request counts used solely to prevent bot abuse, enforce rate limits,
                and keep the service reliable.
              </li>
              <li>
                <strong>Optional local project cache:</strong> Recent project edits and transcripts
                are cached locally in your browser&apos;s IndexedDB and cleared immediately when you
                delete your account or clear site storage.
              </li>
            </ul>
          </section>

          {/* Sub-Processors Table */}
          <section className="space-y-3 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              2. Transparent Sub-Processors
            </h2>
            <p>
              We work with a minimal, trusted set of infrastructure and AI providers to run ZeroCut:
            </p>
            <div className="overflow-x-auto rounded-xl border-2 border-[#171410]">
              <table className="w-full min-w-[560px] text-left text-xs md:text-sm border-collapse">
                <thead>
                  <tr style={{ backgroundColor: "#171410", color: "#faf7ee" }}>
                    <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Provider</th>
                    <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Purpose</th>
                    <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-wider">Handling</th>
                  </tr>
                </thead>
                <tbody>
                  {SUB_PROCESSORS.map(([name, purpose, handling], idx) => (
                    <tr
                      key={name}
                      className="border-t border-[#e2ddd3]"
                      style={{ backgroundColor: idx % 2 === 0 ? "#faf7ee" : "#f2eee3" }}
                    >
                      <td className="px-4 py-3 font-bold text-[#171410] whitespace-nowrap">{name}</td>
                      <td className="px-4 py-3 text-[#2d2922]">{purpose}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#5C5850] whitespace-nowrap">
                        {handling}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              3. Your Rights (India DPDP Act &amp; Global / GDPR Users)
            </h2>
            <p>
              Under India&apos;s Digital Personal Data Protection (DPDP) Act and aligned global
              privacy frameworks (including GDPR), you have the right to:
            </p>
            <ul className="space-y-1.5 list-disc pl-5">
              <li><strong>Access &amp; know</strong> what personal data ZeroCut holds about you.</li>
              <li><strong>Correct</strong> inaccurate account details.</li>
              <li><strong>Withdraw consent</strong> and stop optional AI processing at any time.</li>
              <li>
                <strong>Erase your account &amp; data permanently</strong> anytime on our{" "}
                <Link to="/delete-account" className="text-[#c63d0d] font-bold underline underline-offset-4">
                  Delete Account
                </Link>{" "}
                page (deletes cloud profile, credits, usage logs, and local IndexedDB cache).
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              4. Children&apos;s Privacy (18+)
            </h2>
            <p>
              ZeroCut is intended for users aged <strong>18 and older</strong> (or with verifiable
              parental consent where required by applicable law). We do not knowingly collect data
              from minors and perform <strong>zero behavioral tracking or targeted advertising</strong>{" "}
              on minors.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#2d2922]">
            <h2 className="font-display font-bold text-xl text-[#171410]">
              5. Security &amp; Incident Response
            </h2>
            <p>
              All traffic uses HTTPS/TLS encryption in transit. Cloud database records are encrypted
              at rest and protected by strict Row-Level Security (RLS) policies so users can access
              only their own account records. In the event of a confirmed personal data breach
              affecting user accounts, we will promptly notify affected users and applicable
              authorities in accordance with law.
            </p>
          </section>

          <section
            className="rounded-xl border-2 border-[#171410] p-5 space-y-2 text-sm"
            style={{ backgroundColor: "#e7e1cf", color: "#171410" }}
          >
            <h2 className="font-display font-bold text-lg text-[#171410]">
              6. Grievance Redressal Officer (DPDP Compliance)
            </h2>
            <p className="text-[#2d2922] leading-relaxed">
              For any privacy inquiry, data access/correction request, or grievance under the DPDP
              Act or applicable privacy law, please contact us directly:
            </p>
            <p className="font-mono font-bold text-[#171410]">
              Email:{" "}
              <a href="mailto:purneshwar.dev@gmail.com" className="text-[#c63d0d] underline underline-offset-4">
                purneshwar.dev@gmail.com
              </a>
            </p>
            <p className="text-xs font-mono text-[#5C5850]">
              Target response time: 48–72 hours (and always within statutory timelines).
            </p>
          </section>
        </article>

        <LegalFooter />
      </div>
    </div>
  );
}
