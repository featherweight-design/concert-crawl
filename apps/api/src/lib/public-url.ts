import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/**
 * Addresses a server-side fetch of an admin-supplied URL must never reach:
 * this host, the private network it sits on, and the cloud metadata service.
 * Ranges follow the IANA special-purpose registries (RFC 6890 and its
 * updates). An IPv4-mapped IPv6 address (`::ffff:127.0.0.1`) is checked
 * against the IPv4 rules by `BlockList` itself.
 */
const NON_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including the metadata service
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including broadcast
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64, which can reach IPv4 private space
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, 'ipv6');
}

/** Whether `address` (an IP literal) is on the public internet. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return !NON_PUBLIC.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/** Why a URL may not be fetched: its scheme, or where its host points. */
export class NonPublicUrlError extends Error {
  constructor(
    message: string,
    readonly reason: 'scheme' | 'address' | 'unresolved',
  ) {
    super(message);
    this.name = 'NonPublicUrlError';
  }
}

/**
 * Refuses `url` unless it is http(s) and every address its host resolves to
 * is public. Every address, not the first: a host with one public and one
 * private record could otherwise be fetched on the private one.
 *
 * It narrows, but cannot close, DNS rebinding: the fetch that follows
 * resolves the host again. Each redirect hop must be passed through here too.
 */
export async function assertPublicHttpUrl(url: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new NonPublicUrlError(`Invalid URL: ${url}`, 'scheme');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new NonPublicUrlError(
      `Only http and https are fetched, not ${parsed.protocol}`,
      'scheme',
    );
  }

  // An IPv6 literal keeps its brackets in `hostname`.
  const host = parsed.hostname.replace(/^\[(.*)\]$/, '$1');
  let addresses: string[];
  if (isIP(host) !== 0) {
    addresses = [host];
  } else {
    try {
      const records = await lookup(host, { all: true, verbatim: true });
      addresses = records.map((record) => record.address);
    } catch (err) {
      throw new NonPublicUrlError(
        `Could not resolve ${host}: ${String(err)}`,
        'unresolved',
      );
    }
  }
  if (addresses.length === 0) {
    throw new NonPublicUrlError(`${host} has no addresses`, 'unresolved');
  }
  const blocked = addresses.find((address) => !isPublicAddress(address));
  if (blocked !== undefined) {
    throw new NonPublicUrlError(
      `${host} resolves to a non-public address`,
      'address',
    );
  }
}
