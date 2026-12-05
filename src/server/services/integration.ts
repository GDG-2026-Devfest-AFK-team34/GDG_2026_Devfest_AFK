import type { AuthAdapter } from "@/domain/api";
import type { ImpactAnalyzer } from "@/domain/contracts";
import { postgres, type Database } from "@/server/repositories/postgres";
import { createImpactAnalyzer } from "@/server/analysis/impact-analyzer";
import { durableAuth } from "@/server/auth/durable";
import { BusinessError } from "./core";
import { intentServices } from "./intents";
import { intentReads } from "./read-model";
import { projectWrites } from "./project-writes";

// Member-owned adapters are wired here with static imports when merged; no simulated fallback.
const adapters: { auth?:AuthAdapter; analyzeImpact?:ImpactAnalyzer } = { analyzeImpact: createImpactAnalyzer() };
let db:Database|undefined;
export function createBackend(db:Database, integrations:typeof adapters={}) {
  return { db, writes:intentServices(db,integrations.analyzeImpact), reads:intentReads(db), projectWrites:projectWrites(db), auth:integrations.auth };
}
export function backend() {
  const url=process.env.DATABASE_URL;
  if(!url) throw new BusinessError("SERVICE_UNAVAILABLE","Database is not configured");
  db??=postgres(url);
  return createBackend(db,{...adapters,auth:adapters.auth??durableAuth(db)});
}
