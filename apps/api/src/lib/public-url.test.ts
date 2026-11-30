import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockLookup } = vi.hoisted(() => ({ mockLookup: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: mockLookup }));

import {
  assertPublicHttpUrl,
  isPublicAddress,
  LOOKUP_TIMEOUT_MS,
  NonPublicUrlError,
} from './public-url.js';

const records = (...addresses: string[]) =>
  addresses.map((address) => ({
    address,
    family: address.includes(':') ? 6 : 4,
  }));

async function reasonFor(url: string): Promise<string | null> {
  try {
    await assertPublicHttpUrl(url);
    return null;
  } catch (err) {
    if (err instanceof NonPublicUrlError) return err.reason;
    throw err;
  }
}

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '64:ff9b::a00:1',
    '64:ff9b:1::a00:1',
    '::7f00:1',
    '2002:7f00:1::',
    '2002:a00:1::1',
    '192.88.99.1',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111'])(
    'allows %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it('refuses something that is not an IP', () => {
    expect(isPublicAddress('example.com')).toBe(false);
  });
});

describe('assertPublicHttpUrl', () => {
  beforeEach(() => {
    mockLookup.mockReset();
  });

  it.each([
    'file:///etc/passwd',
    'ftp://example.com/robots.txt',
    'gopher://example.com/',
    'javascript:alert(1)',
    'not a url',
  ])('refuses %s by scheme', async (url) => {
    expect(await reasonFor(url)).toBe('scheme');
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it.each([
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://0x7f.1/',
    'http://2130706433/',
    'https://10.0.0.5/',
  ])('refuses the IP literal in %s without a lookup', async (url) => {
    expect(await reasonFor(url)).toBe('address');
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it.each(['https://example.com:6379/', 'http://example.com:8080/'])(
    'refuses the non-default port in %s without a lookup',
    async (url) => {
      expect(await reasonFor(url)).toBe('port');
      expect(mockLookup).not.toHaveBeenCalled();
    },
  );

  it('allows an explicit default port', async () => {
    mockLookup.mockResolvedValue(records('93.184.216.34'));
    expect(await reasonFor('https://example.com:443/')).toBeNull();
  });

  it('refuses a name that resolves to loopback', async () => {
    mockLookup.mockResolvedValue(records('127.0.0.1'));
    expect(await reasonFor('http://localhost/')).toBe('address');
  });

  it('refuses a name with any private record among public ones', async () => {
    mockLookup.mockResolvedValue(records('93.184.216.34', '10.0.0.7'));
    expect(await reasonFor('https://mixed.example/')).toBe('address');
  });

  it('allows a name whose every record is public', async () => {
    mockLookup.mockResolvedValue(records('93.184.216.34', '2606:4700::1111'));
    expect(await reasonFor('https://www.ogdentheatre.com/')).toBeNull();
    expect(mockLookup).toHaveBeenCalledWith('www.ogdentheatre.com', {
      all: true,
      verbatim: true,
    });
  });

  it('reports a name that does not resolve as unresolved', async () => {
    mockLookup.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    expect(await reasonFor('https://nowhere.invalid/')).toBe('unresolved');
  });

  it('reports a lookup that never answers as unresolved', async () => {
    vi.useFakeTimers();
    try {
      mockLookup.mockReturnValue(new Promise(() => undefined));
      const reason = reasonFor('https://slow.example/');
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS);
      expect(await reason).toBe('unresolved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a name with no records as unresolved', async () => {
    mockLookup.mockResolvedValue([]);
    expect(await reasonFor('https://empty.example/')).toBe('unresolved');
  });
});
