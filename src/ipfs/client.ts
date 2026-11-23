import { buildGatewayUrl, DEFAULT_GATEWAY } from "./gateway";

/** Content-addressed download of WASM modules. */
export interface IpfsClient {
  fetchBytes(cid: string): Promise<Uint8Array>;
}

export interface HttpIpfsClientOptions {
  gateway?: string;
  /** Injectable for tests. */
  fetchFn?: typeof fetch;
}

export function createHttpIpfsClient(options: HttpIpfsClientOptions = {}): IpfsClient {
  const gateway = options.gateway ?? DEFAULT_GATEWAY;
  const doFetch = options.fetchFn ?? fetch;
  return {
    async fetchBytes(cid: string): Promise<Uint8Array> {
      const url = buildGatewayUrl(gateway, cid);
      const response = await doFetch(url);
      if (!response.ok) throw new Error(`IPFS gateway returned ${response.status} for ${cid}`);
      const buffer = await response.arrayBuffer();
      return new Uint8Array(buffer);
    },
  };
}
