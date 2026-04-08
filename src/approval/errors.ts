export class ApprovalError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = "ApprovalError";
  }
}

export class ApprovalValidationError extends ApprovalError {
  constructor(message: string) {
    super(message, "approval.validation");
    this.name = "ApprovalValidationError";
  }
}

export class ApprovalReplayMissError extends ApprovalError {
  constructor(fingerprint: string) {
    super(`No recorded approval decision for fingerprint ${fingerprint}`, "approval.replay_miss");
    this.name = "ApprovalReplayMissError";
  }
}

export class ApprovalTransportError extends ApprovalError {
  constructor(message: string) {
    super(message, "approval.transport");
    this.name = "ApprovalTransportError";
  }
}
