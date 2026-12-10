import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* The commit being built, shown in the report footer so a stale device can be seen. */
  env: { NEXT_PUBLIC_BUILD_ID: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "dev").slice(0, 7) },
};

export default nextConfig;
