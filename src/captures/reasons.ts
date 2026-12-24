// PLA-I125-1: why there is no photo, or no room to take it in, from one closed list, and whose failure each one is. The
// owner of a reason is who fixes it, so nobody receives a failure that is not theirs:
//   camera   Plania's own browser
//   setup    the machine and the project's settings (the checkout, the install, the start, the test account)
//   data     the copy of the database (the clone, the migrations, the seed, the fake rows)
//   change   the code being reviewed
// login_required is the setup's: the test account could not get in, which redelivering the same code never fixes
// (PLA-I108-4). Migration 0113 holds the same two lists: a new code goes in both.
export const FAILURE_OWNERS = ["camera", "setup", "data", "change"] as const;
export type FailureOwner = (typeof FAILURE_OWNERS)[number];

export const FAILURE_REASONS = {
  camera_not_ready: "camera", // the browser is missing or did not open
  camera_crashed: "camera", // the browser died while it was taking photos
  setup_failed: "setup", // the checkout, the install, the port or the app's start failed
  data_failed: "data", // the database could not be cloned, migrated or seeded
  page_error: "change", // the page answered a server error or drew the framework's error screen
  page_not_found: "change", // the address answers «not found»
  login_required: "setup", // the page sent the test account to the sign-in, or refused it
  wrong_address: "change", // the browser ended on another page than the one declared
  change_broke_page: "change", // the page worked before this change and does not now
} as const satisfies Record<string, FailureOwner>;

export type FailureReason = keyof typeof FAILURE_REASONS;

export const ownerOf = (reason: FailureReason): FailureOwner => FAILURE_REASONS[reason];
