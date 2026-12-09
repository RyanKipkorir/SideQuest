import { defineConfig } from "@neon/config/v1";

/**
 * SideQuest Neon policy. Branches:
 *   production  the default branch (the brief's "main")
 *   staging     long-lived, child of production
 *   dev         long-lived, child of production; what local development and `npm run api` use
 *   anything else: a short-lived branch per pull request, deleted after 7 days
 *
 * Runtime traffic uses the pooled DATABASE_URL; migrations use DATABASE_URL_UNPOOLED.
 */
const LONG_LIVED = new Set(["staging", "dev"]);

/**
 * Production should not scale to zero (the brief). An always-on compute uses ~180 CU-hours a month
 * at 0.25 CU, more than the Free plan allows, and running out suspends the whole project. Flip this
 * to true once the project is on a paid plan.
 */
const PRODUCTION_ALWAYS_ON = false;

export default defineConfig({
  auth: false,
  branch: (branch) => {
    if (branch.isDefault) {
      return PRODUCTION_ALWAYS_ON ? { computeSettings: { suspendTimeout: false } } : {};
    }
    if (LONG_LIVED.has(branch.name)) {
      // Non-production branches may scale to zero; the API and migrator retry their first connection.
      return {};
    }
    if (!branch.exists) {
      // Per-PR and scratch branches expire on their own.
      return { ttl: "7d" };
    }
    return {};
  },
});
