import dns from 'node:dns';
import { env, isProd } from './env.js';

// Some local DNS resolvers (e.g. loopback DNS on Windows) refuse SRV/TXT queries,
// which breaks `mongodb+srv://` connections. Override with public DNS in development only.
export function configureDns() {
  if (isProd) return;
  if (!env.MONGODB_URI.startsWith('mongodb+srv://')) return;

  const servers = dns.getServers();
  const onlyLoopback =
    servers.length > 0 &&
    servers.every((s) => s === '127.0.0.1' || s.startsWith('127.') || s === '::1' || s.startsWith('fec0:'));
  if (!onlyLoopback) return;

  try {
    dns.setServers(['8.8.8.8', '1.1.1.1', '1.0.0.1']);
  } catch {
    // Ignore if the runtime disallows overriding DNS servers.
  }
}
