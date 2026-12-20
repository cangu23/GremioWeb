/** @type {import('next').NextConfig} */
const nextConfig = {
  // Output standalone mode: produces a minimal self-contained server suitable for Docker
  // https://nextjs.org/docs/pages/api-reference/next-config-js/output
  output: 'standalone',

  // Performance & Speed Optimizations
  swcMinify: true,
  compress: true,
  reactStrictMode: true,

  transpilePackages: ['@gremio-estelar/shared'],

  // Rewrite /api requests to the Express backend running on internal port 4001
  // This avoids the need for a reverse proxy — Next.js handles frontend + proxies API calls
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'http://127.0.0.1:4001/api/:path*',
      },
      {
        source: '/uploads/:path*',
        destination: 'http://127.0.0.1:4001/uploads/:path*',
      },
      // WebSocket upgrade requests also go through the same host.
      // Dos entradas: el path raíz exacto (/socket.io sin segmentos, que es el
      // que usa el handshake de Socket.IO con trailing-slash normalizado por
      // Next.js) y el wildcard de subpaths.
      {
        source: '/socket.io',
        destination: 'http://127.0.0.1:4001/socket.io',
      },
      {
        source: '/socket.io/:path*',
        destination: 'http://127.0.0.1:4001/socket.io/:path*',
      },
    ];
  },

  experimental: {
    optimizePackageImports: ['@gremio-estelar/shared'],
  },

  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: '*.r2.dev' },
      { protocol: 'https', hostname: '*.r2.cloudflarestorage.com' },
      { protocol: 'https', hostname: 'cdn.discordapp.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
      { protocol: 'https', hostname: 'gremioestelar.com' },
      { protocol: 'https', hostname: '*.gremioestelar.com' },
      { protocol: 'https', hostname: 'gremioweb.onrender.com' },
      { protocol: 'https', hostname: 'gremioweb-hnq1.onrender.com' },
      { protocol: 'https', hostname: 'static-cdn.jtvnw.net' },
      { protocol: 'https', hostname: 'yt3.ggpht.com' },
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
    ],
  },

  // Disable ESLint during builds (handled separately)
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;