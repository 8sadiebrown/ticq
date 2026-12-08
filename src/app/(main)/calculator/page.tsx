import { Calculator } from "@/components/client";

export const metadata = { title: "What if" };

export default function Page() {
  return (
    <div className="grid">
      <p className="kicker">What if</p>
      <h1>$50 a month</h1>
      <p className="muted">An illustration of compound growth. Assumptions are one tap away. This is not a forecast and not a product recommendation.</p>
      <Calculator />
    </div>
  );
}
