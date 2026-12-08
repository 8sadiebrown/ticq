import { bootstrap } from "../src/lib/seed";

bootstrap()
  .then(() => {
    console.log("seeded");
  })
  .catch((error) => {
    console.error("SEED_FAIL", error);
    process.exit(1);
  });
