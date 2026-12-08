export interface ConnectedWallet {
  providerName: string;
  publicKey: string;
}

declare global {
  interface Window {
    solana?: {
      isPhantom?: boolean;
      isSolflare?: boolean;
      isBackpack?: boolean;
      publicKey?: { toString(): string };
      connect: () => Promise<{ publicKey: { toString(): string } }>;
      disconnect: () => Promise<void>;
    };
    solflare?: {
      isSolflare?: boolean;
      publicKey?: { toString(): string };
      connect: () => Promise<boolean>;
      disconnect: () => Promise<void>;
    };
  }
}

export async function connectWallet(): Promise<ConnectedWallet> {
  const provider = window.solana?.isPhantom
    ? { name: 'Phantom', p: window.solana }
    : window.solflare?.isSolflare
    ? { name: 'Solflare', p: window.solflare }
    : window.solana
    ? { name: window.solana.isBackpack ? 'Backpack' : 'Solana Wallet', p: window.solana }
    : null;

  if (!provider) {
    throw new Error('No Solana wallet detected. Install Phantom or Solflare to connect.');
  }
  const res = await provider.p.connect();
  const pk = (res as any)?.publicKey?.toString?.() || provider.p.publicKey?.toString?.();
  if (!pk) throw new Error('Wallet did not return a public key.');
  return { providerName: provider.name, publicKey: pk };
}

export async function disconnectWallet(): Promise<void> {
  if (window.solana?.disconnect) await window.solana.disconnect();
  else if (window.solflare?.disconnect) await window.solflare.disconnect();
}

export function dexPoolUrl(dexId: string, poolAddress: string): string {
  if (/meteora/i.test(dexId)) return `https://app.meteora.ag/dlmm/${poolAddress}`;
  if (/orca/i.test(dexId)) return `https://www.orca.so/pools/${poolAddress}`;
  if (/raydium/i.test(dexId)) return `https://raydium.io/liquidity-pools/?token=${poolAddress}`;
  return `https://solscan.io/account/${poolAddress}`;
}

export function solscanAccountUrl(addr: string): string {
  return `https://solscan.io/account/${encodeURIComponent(addr)}`;
}
