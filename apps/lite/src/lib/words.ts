import { NOSTR_KEY_DERIVATION_MESSAGE, bindingStatement, buildBindingEvent, deriveNostrIdentity, type NostrEvent } from "@ortis-protocol/nostr";
import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import {
  concatHex, encodeAbiParameters, encodeFunctionData, getContractAddress, hashMessage, hashTypedData, keccak256,
  numberToHex, parseAbi, serializeErc6492Signature, zeroAddress, type Address, type Hex,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";

/**
 * An account made of 12 words, in this browser and nowhere else. No server takes
 * part: the words give the account key, the account key gives the address and the
 * public posting key.
 *
 * The same words give the same account in the Ortis app. Everything below has to
 * match `apps/expo/lib/passkey` (`words.ts`, `ecdsa-safe.ts`) byte for byte, and
 * `test/words.test.ts` checks it against the app's own vector.
 *
 * This file is loaded only when somebody opens sign-up: it is most of the app's size.
 */

const CHAIN_ID = 100;
const SAFE_L2: Address = "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762";
const FACTORY: Address = "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67";
const MODULE_4337: Address = "0x75cf11467937ce3F2f357CE24ffc3DBF8fD5c226";
const MODULE_SETUP: Address = "0x2dd68b007B46fBe91B9A7c3EDa5A7a1063cB5b47";
const MODULE_RECOVERY: Address = "0x38275826E1933303E508433dD5f289315Da2541c";
const PROXY_CREATION_CODE: Hex =
  "0x608060405234801561001057600080fd5b506040516101e63803806101e68339818101604052602081101561003357600080fd5b8101908080519060200190929190505050600073ffffffffffffffffffffffffffffffffffffffff168173ffffffffffffffffffffffffffffffffffffffff1614156100ca576040517f08c379a00000000000000000000000000000000000000000000000000000000081526004018080602001828103825260228152602001806101c46022913960400191505060405180910390fd5b806000806101000a81548173ffffffffffffffffffffffffffffffffffffffff021916908373ffffffffffffffffffffffffffffffffffffffff1602179055505060ab806101196000396000f3fe608060405273ffffffffffffffffffffffffffffffffffffffff600054167fa619486e0000000000000000000000000000000000000000000000000000000060003514156050578060005260206000f35b3660008037600080366000845af43d6000803e60008114156070573d6000fd5b3d6000f3fea264697066735822122003d1488ee65e08fa41e58e888a9865554c535f2c77126a82cb4c0f917f31441364736f6c63430007060033496e76616c69642073696e676c65746f6e20616464726573732070726f7669646564";

const safeAbi = parseAbi([
  "function setup(address[] _owners, uint256 _threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)",
  "function enableModules(address[] modules)",
  "function createProxyWithNonce(address _singleton, bytes initializer, uint256 saltNonce) returns (address proxy)",
]);

/** The Safe this key will own. It gets its address now and is deployed with its first transaction. */
function safeFor(owner: Address): { address: Address; factoryData: Hex } {
  const enable = encodeFunctionData({ abi: safeAbi, functionName: "enableModules", args: [[MODULE_4337, MODULE_RECOVERY]] });
  const initializer = encodeFunctionData({
    abi: safeAbi,
    functionName: "setup",
    args: [[owner], 1n, MODULE_SETUP, enable, MODULE_4337, zeroAddress, 0n, zeroAddress],
  });
  const salt = keccak256(concatHex([keccak256(initializer), numberToHex(0n, { size: 32 })]));
  const bytecode = concatHex([PROXY_CREATION_CODE, encodeAbiParameters([{ type: "address" }], [SAFE_L2])]);
  return {
    address: getContractAddress({ opcode: "CREATE2", from: FACTORY, salt, bytecode }),
    factoryData: encodeFunctionData({ abi: safeAbi, functionName: "createProxyWithNonce", args: [SAFE_L2, initializer, 0n] }),
  };
}

export const newWords = (): string => generateMnemonic(wordlist, 128);

export const normalizeWords = (input: string): string => input.normalize("NFKD").toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** A sentence about what is wrong with typed words, or null when they are fine. */
export function wordsProblem(input: string): string | null {
  const words = normalizeWords(input).split(" ").filter(Boolean);
  const unknown = words.filter((w) => !wordlist.includes(w));
  if (unknown.length) return `Dieses Wort kennen wir nicht: ${unknown.join(", ")}`;
  if (words.length !== 12) return "Es müssen genau 12 Wörter sein.";
  if (!validateMnemonic(words.join(" "), wordlist)) return "Die Wörter passen nicht zusammen. Prüfe die Reihenfolge und die Schreibweise.";
  return null;
}

export type Registration = { wallet: string; pubkey_hex: string; eth_signature: string; binding_event: NostrEvent };

export interface WordsAccount {
  wallet: Address;
  /** The member's public posting key, and the secret behind it. Use it, then let go of it. */
  publicKey: string;
  secretKey: Uint8Array;
  /** Both signatures the node asks for (OSP-4 section 3.2). */
  registration: () => Promise<Registration>;
}

export async function accountFromWords(input: string): Promise<WordsAccount> {
  const problem = wordsProblem(input);
  if (problem) throw new Error(problem);
  const owner = mnemonicToAccount(normalizeWords(input));
  const safe = safeFor(owner.address);
  const nostr = deriveNostrIdentity(await owner.signMessage({ message: NOSTR_KEY_DERIVATION_MESSAGE }));

  /** The Safe signs through its owner; the wrapper lets a node check it before the Safe is deployed. */
  const signAsSafe = async (message: string): Promise<Hex> => {
    const signature = await owner.sign({ hash: safeMessageHash(safe.address, hashMessage(message)) });
    return serializeErc6492Signature({ address: FACTORY, data: safe.factoryData, signature });
  };

  return {
    wallet: safe.address,
    publicKey: nostr.publicKey,
    secretKey: nostr.secretKey,
    registration: async () => ({
      wallet: safe.address.toLowerCase(),
      pubkey_hex: nostr.publicKey,
      eth_signature: await signAsSafe(bindingStatement({ account: safe.address, npub: nostr.npub })),
      binding_event: buildBindingEvent(nostr.secretKey, safe.address),
    }),
  };
}

export const safeMessageHash = (safe: Address, hash: Hex): Hex =>
  hashTypedData({
    domain: { chainId: CHAIN_ID, verifyingContract: safe },
    types: { SafeMessage: [{ name: "message", type: "bytes" }] },
    primaryType: "SafeMessage",
    message: { message: hash },
  });
