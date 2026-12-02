// Snapback deployment: chains, contract addresses, explorers. Mirrors deployments/snapback.env.
export const CHAINS = {
  base: {
    key: "base",
    id: 84532,
    hex: "0x14a34",
    name: "Base Sepolia",
    short: "Base",
    rpc: "https://sepolia.base.org",
    explorer: "https://base-sepolia.blockscout.com",
    blockTime: 0.2,
    color: "#3B6BFF",
  },
  uni: {
    key: "uni",
    id: 1301,
    hex: "0x515",
    name: "Unichain Sepolia",
    short: "Unichain",
    rpc: "https://sepolia.unichain.org",
    explorer: "https://sepolia.uniscan.xyz",
    blockTime: 1.0,
    color: "#FF5FA2",
  },
  lasna: {
    key: "lasna",
    id: 5318007,
    hex: "0x512577",
    name: "Reactive Lasna",
    short: "Lasna",
    rpc: "https://lasna-rpc.rnk.dev/",
    explorer: "https://lasna.reactscan.net",
    blockTime: 1.09,
    color: "#B8F236",
  },
};

export const ADDR = {
  base: {
    pool: "0x406211bEe4F4DabD844E930cd645ceF725f30726",
    executor: "0xabE2762fE2517fD979a09D376AB64FE1066f8F89",
    gapMaker: "0xC01427DC9DCA7089F60293F92e46cEa6790f4c28",
    eth: "0x09c921B94A21584Db581F6e9B40876c54d9d6E3A",
    usd: "0x2DB54c7cE2f879e597CBA86D672647d568427433",
  },
  uni: {
    pool: "0xaAcb008b26E5Df7f21a01D40cD0264F0B9968E7d",
    executor: "0x69E77Fa5eEE4AdDad712A6EBddFA743Ae51Dc646",
    gapMaker: "0x09c921B94A21584Db581F6e9B40876c54d9d6E3A",
    eth: "0xA6add0c588e2aD8Dab61d7d34196e3A6ED211c19",
    usd: "0x46403446365b4E56451D7e05f049e89d411b30EC",
  },
  brain: "0x8E15835295090716233eEA194824F22f998CF54c",
  system: "0x8888888888888888888888888888888888888888",
};

export const REPO = "https://github.com/OxTEJIRI/snapback";

export const txUrl = (chain, hash) => `${CHAINS[chain].explorer}/tx/${hash}`;
export const addrUrl = (chain, a) => `${CHAINS[chain].explorer}/address/${a}`;

/** Brain parameters (SnapbackBrain defaults). */
export const BRAIN = { thresholdBps: 80, cooldownSeconds: 8, maxEthPerRun: 10, costPerRun: 0.052 };
