type SpacesCoreConfig = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

type SpacesPublicConfig = {
  endpoint: string;
  bucket: string;
};

export function getSpacesCoreConfig(): SpacesCoreConfig | null {
  const endpoint = process.env.SPACES_ENDPOINT;
  const bucket = process.env.SPACES_BUCKET;
  const accessKeyId = process.env.SPACES_KEY;
  const secretAccessKey = process.env.SPACES_SECRET;

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

export function getSpacesPublicConfig(): SpacesPublicConfig | null {
  const endpoint = process.env.SPACES_ENDPOINT;
  const bucket = process.env.SPACES_BUCKET;

  if (!endpoint || !bucket) {
    return null;
  }

  return {
    endpoint,
    bucket,
  };
}

export function getSpacesRegion(): string | null {
  return process.env.SPACES_REGION || null;
}

export function getSpacesHost(endpoint: string): string {
  return new URL(endpoint).host;
}

export function toSpacesCdnHost(host: string): string {
  return host.replace('digitaloceanspaces.com', 'cdn.digitaloceanspaces.com');
}

export function getSpacesCdnBaseUrl(bucket: string, host: string): string {
  const cdnUrl = process.env.SPACES_CDN_URL;
  if (cdnUrl) {
    return cdnUrl.endsWith('/') ? cdnUrl.slice(0, -1) : cdnUrl;
  }
  return `https://${bucket}.${toSpacesCdnHost(host)}`;
}

export function resolveStoragePublicUrl(objectKey: string): string {
  const spaces = getSpacesPublicConfig();
  if (!spaces) return '';
  const host = getSpacesHost(spaces.endpoint);
  const cdnBase = getSpacesCdnBaseUrl(spaces.bucket, host);
  // Ensure the key is properly encoded as a URI path
  const encodedKey = objectKey
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/');
  return `${cdnBase}/${encodedKey}`;
}

// Reading-book assets were restored into a new R2 bucket after the original
// bucket was deleted; rewrite the dead public host to the new one.
const LEGACY_R2_PUBLIC_HOST = 'pub-a81c0e422cb6491f9cdbc6d42edf42f1.r2.dev';
const RESTORED_R2_PUBLIC_HOST = 'pub-5b1e28a21a2b4a0783fa203b45c4d47e.r2.dev';

export function normalizeStoragePublicUrl(
  inputUrl: string | null | undefined
): string | null | undefined {
  if (!inputUrl) return inputUrl;
  if (!inputUrl.startsWith('http://') && !inputUrl.startsWith('https://')) {
    return inputUrl;
  }

  try {
    const parsed = new URL(inputUrl);
    if (parsed.host.toLowerCase() === LEGACY_R2_PUBLIC_HOST) {
      parsed.host = RESTORED_R2_PUBLIC_HOST;
      parsed.protocol = 'https:';
      return parsed.toString();
    }
  } catch {
    return inputUrl;
  }

  const spaces = getSpacesPublicConfig();
  const cdnUrl = process.env.SPACES_CDN_URL;
  if (!spaces || !cdnUrl) {
    return inputUrl;
  }

  try {
    const currentUrl = new URL(inputUrl);
    const endpointHost = `${spaces.bucket}.${getSpacesHost(spaces.endpoint)}`;

    const host = currentUrl.host.toLowerCase();
    const isLegacyStorageHost =
      host === endpointHost.toLowerCase() ||
      host.endsWith('.digitaloceanspaces.com') ||
      host.endsWith('.r2.cloudflarestorage.com');

    if (!isLegacyStorageHost) {
      return inputUrl;
    }

    // Convert legacy host to current CDN host
    const objectKey = currentUrl.pathname.startsWith('/')
      ? currentUrl.pathname.slice(1)
      : currentUrl.pathname;

    return resolveStoragePublicUrl(objectKey);
  } catch {
    return inputUrl;
  }
}
