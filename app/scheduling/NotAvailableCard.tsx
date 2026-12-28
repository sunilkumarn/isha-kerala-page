/** The "Not available" card, as Settings shows it for a page that is not for this login. */
export function NotAvailableCard({ text = "This page is not available for your login.", children }: { text?: string; children?: React.ReactNode }) {
  return <div className="card" role="alert"><h2>Not available</h2><p className="sub">{text}</p>{children}</div>;
}
