import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The repo has two lockfiles (Switchboard's and this one); this folder is the dashboard's root.
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
