import { Storage } from "nsh";
import { useTestStorage } from "../src/settings/storage";

useTestStorage(Storage);
await import("../App");
