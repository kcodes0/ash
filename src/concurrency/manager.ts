import type {
  LeaseRequestResult,
  SessionConcurrencyInspection,
  SessionConcurrencyState,
  SessionContentionRecord,
  SessionLeaseRecord,
  SessionLeaseRequest,
} from "./types.js";
import {
  activeReaderLeases,
  activeWriterLease,
  applyLeaseGrant,
  applyLeaseRelease,
  createConcurrencyState,
  evaluateLeaseRequest,
} from "./types.js";

export interface ConcurrencyTransition {
  state: SessionConcurrencyState;
  lease?: SessionLeaseRecord;
  contention?: SessionContentionRecord;
}

export function createEmptyInspection(
  leases: SessionLeaseRecord[],
  contentions: SessionContentionRecord[],
  state?: SessionConcurrencyState,
): SessionConcurrencyInspection {
  const effectiveState =
    state ??
    createConcurrencyState(new Date().toISOString());
  const writer = activeWriterLease(leases);

  return {
    state: effectiveState,
    ...(writer ? { activeWriterLease: writer } : {}),
    activeReaderLeases: activeReaderLeases(leases),
    leases,
    contentions,
  };
}

export function requestLease(
  state: SessionConcurrencyState,
  leases: SessionLeaseRecord[],
  request: SessionLeaseRequest,
): LeaseRequestResult {
  return evaluateLeaseRequest(state, leases, request);
}

export function grantLease(
  state: SessionConcurrencyState,
  lease: SessionLeaseRecord,
  now: string,
): SessionConcurrencyState {
  return applyLeaseGrant(state, lease, now);
}

export function releaseLease(
  state: SessionConcurrencyState,
  lease: SessionLeaseRecord,
  now: string,
): SessionConcurrencyState {
  return applyLeaseRelease(state, lease, now);
}
