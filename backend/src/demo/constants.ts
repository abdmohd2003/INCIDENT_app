export const DEMO_VIEWER_ID = "c000000000000000000000001";
export const DEMO_WORKSPACE_ID = "c000000000000000000000900";
export const DEMO_INCIDENT_ID = "c000000000000000000000101";
export const DEMO_USER_IDS = [1, 2, 3, 4].map((value) => `c${String(value).padStart(24, "0")}`);
export const DEMO_INCIDENT_IDS = Array.from({ length: 12 }, (_, index) => `c${String(101 + index).padStart(24, "0")}`);
