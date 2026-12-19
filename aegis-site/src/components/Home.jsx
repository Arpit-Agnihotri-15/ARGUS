import { CyberGlobe3D } from "./CyberGlobe3D";
import { ThreatDetonationChamber } from "./ThreatDetonationChamber";
import { ConfusableInspector } from "./ConfusableInspector";
export function Home({ navigate, status, theme }) {
  return (
    <>
      <section className="bg-fade border-b border-line">
        <div className="page grid lg:grid-cols-2 items-center gap-12 md:py-20">
          <div className="space-y-6">
            <p className="eyeline">
              Email protection · Gmail &amp; Outlook Web
            </p>
            <h1 className="text-4xl sm:text-6xl font-semibold tracking-tight">
              Know what to verify{" "}
              <span className="text-mint">before you act.</span>
            </h1>
            <p className="text-muted text-lg max-w-lg">
              A familiar sender can still ask for a risky payment. A.E.G.I.S.
              helps you review the request, see the warning signs and choose a
              safer next step.
            </p>
            <div className="flex gap-3 flex-wrap">
              <button
                className="primary"
                onClick={() => navigate("scorecard", "help")}
              >
                Set up extension →
              </button>
              <a className="control" href="#demo">
                Try the simulator
              </a>
            </div>
            <p className="text-sm text-muted">Extension · {status}</p>
          </div>
          <div className="orb">
            <CyberGlobe3D theme={theme} />
          </div>
        </div>
      </section>
      <div className="page space-y-12">
        <section id="demo">
          <ThreatDetonationChamber />
        </section>
        <div className="grid lg:grid-cols-[2fr_3fr] gap-6 items-start">
          {" "}
          <div className="sheet shadow-xl space-y-5">
            <div className="eyeline flex justify-between border-b border-line pb-4">
              <span>Inbox preview</span>
              <span className="text-muted">Example</span>
            </div>
            <div>
              <h2 className="font-semibold text-xl">
                New bank details for today’s invoice
              </h2>
              <p className="text-muted">Accounts · billing@example.org</p>
            </div>
            <p>
              “Please use the new account below for today’s transfer. Can you
              confirm payment by 4 pm?”
            </p>
            <div className="p-5 rounded-xl bg-amber/10 border border-amber/30 space-y-3">
              <p className="text-amber font-semibold">
                Verify the payment change
              </p>
              <p>
                The account changed and the sender set a short deadline. Call
                the supplier using the number already on file.
              </p>
            </div>
            <p className="text-sm text-muted">
              Proof of Action · Check the request independently of the sender’s
              identity.
            </p>
          </div>
          <ConfusableInspector />
        </div>
        <button className="primary" onClick={() => navigate("architecture")}>
          Explore the detection pipeline →
        </button>
      </div>
    </>
  );
}
