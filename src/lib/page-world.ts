import { io } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser } from "./auth";
import { loadWorld } from "./world";

export async function pageWorld(book?: string) {
  await io();
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!user.onboarding_complete) redirect("/onboarding");
  return loadWorld(user, book);
}
