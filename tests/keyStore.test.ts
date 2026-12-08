import { MemoryKeyStore } from "../src/stores/keyStore.js";
import { keyStoreContract } from "./contracts/keyStore.contract.js";

keyStoreContract("memory", () => new MemoryKeyStore());
