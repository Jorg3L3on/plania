// PLA-I125-2: why a photo did not come out, as a code. The closed list belongs to step 1 (src/captures/reasons.ts);
// this copy, with its names, goes once that file is on the branch.
export const FAILURE_REASONS = {
  camera_not_ready: "camera", // the browser is missing or did not open, or the page was never ready for its photo
  camera_crashed: "camera",
  setup_failed: "setup",
  data_failed: "data",
  page_error: "change",
  page_not_found: "change",
  login_required: "setup",
  wrong_address: "change",
  change_broke_page: "change",
} as const;
export type FailureReason = keyof typeof FAILURE_REASONS;
export const ownerOf = (reason: FailureReason) => FAILURE_REASONS[reason];
