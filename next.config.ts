import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep framework-generated agent instruction files out of the public repo.
  agentRules: false,
};

export default nextConfig;
