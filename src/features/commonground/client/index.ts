import { getDataSource, type CommonGroundClient } from "./client";
import { httpClient } from "./http-client";
import { withAutoPolicy } from "../fixtures/fixture-auto";
import { fixtureClient } from "../fixtures/fixture-client";

const fixtureWithPolicy = withAutoPolicy(fixtureClient);

/**
 * NEXT_PUBLIC_CG_DATA_SOURCE=api 이면 실제 REST, 그 외에는 명시적으로 표시되는 개발용 fixture.
 * 실제 API 요청이 실패해도 fixture로 바꾸지 않는다.
 */
export function getClient(): CommonGroundClient {
  return getDataSource() === "api" ? httpClient : fixtureWithPolicy;
}

export { ApiError, errorMessage, getDataSource } from "./client";
export type { CommonGroundClient, DataSource } from "./client";
