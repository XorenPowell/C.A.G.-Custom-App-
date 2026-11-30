/**
 * The anonymous device token. It is a random id in a cookie, with no personal
 * data. A guest's requests are stored with it, so the same device can see them
 * again, and they are claimed when that person signs in.
 * The proxy sets the cookie. Nothing else should create it.
 */
export const DEVICE_COOKIE = "cag_device";

/**
 * A one-line message for the next page, set for about 30 seconds after sign-in.
 * Value "claim_failed" means guest requests could not be linked to the account.
 */
export const FLASH_COOKIE = "cag_flash";

/** Two years, in seconds. */
export const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 730;
