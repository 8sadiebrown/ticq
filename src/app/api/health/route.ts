import { bootstrap, documentCount } from "@/lib/seed";

export async function GET() {
  await bootstrap();
  return Response.json({ ok: true, name: "Ticq", documents: await documentCount() });
}
