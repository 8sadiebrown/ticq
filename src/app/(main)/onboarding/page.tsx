import { io } from "next/cache";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/client";
import { currentUser } from "@/lib/auth";

export const metadata = { title: "Welcome" };

export default async function OnboardingPage() {
  await io();
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.onboarding_complete) redirect("/brief");
  return (
    <div data-narrow style={{ maxWidth: 720 }}>
      <p className="kicker">Welcome to Ticq</p>
      <h1>Every move, explained.</h1>
      <p className="muted">Tell us a time zone, what you want to learn, and whether to track practice money, real holdings, or both. Nothing in the app is hidden based on experience.</p>
      <OnboardingForm />
    </div>
  );
}
