import path from "path";
import { defineConfig } from "vitest/config";

// db.ts opens an in-memory database when Next reports the production-build phase,
// so tests never touch data/vball.db.
const NEXT_BUILD_PHASE = "phase-production-build";

export default defineConfig({
	resolve: { alias: { "@": path.resolve(__dirname, "src") } },
	test: {
		include: ["src/**/*.test.ts"],
		env: { NEXT_PHASE: NEXT_BUILD_PHASE },
	},
});
