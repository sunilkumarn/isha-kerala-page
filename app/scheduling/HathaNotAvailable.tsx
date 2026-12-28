import { NotAvailableCard } from "./NotAvailableCard";

/** A request that a Hatha-only person may not open: another program's, or one that no longer exists. */
export default function HathaNotAvailable({ go }: { go: () => void }) {
  return <NotAvailableCard text="This request is not a Hatha program, or it no longer exists."><div className="acts"><button type="button" className="o" onClick={go}>Back to Home</button></div></NotAvailableCard>;
}
