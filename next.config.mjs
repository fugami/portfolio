/** @type {import('next').NextConfig} */
const nextConfig = {
  // Hide the local-only Next.js "N" badge so the preview matches the site.
  devIndicators: false,
  images: {
    remotePatterns: [
      // Allow Supabase Storage public URLs (host filled in once configured).
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
};

export default nextConfig;
