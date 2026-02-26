import { randomBytes } from 'crypto';

const TOKEN_PREFIX = 'wh_tok_';
const TOKEN_BYTES = 48; // 48 raw bytes → 64 base64url chars

/**
 * Generates a cryptographically secure, URL-safe webhook token.
 * Format : wh_tok_<64-char base64url string>
 * Length : ~71 chars total
 * Example: wh_tok_aB3cD4eF5gH6iJ7kL8mN9oP0qR1sT2uV3wX4yZ5
 *
 * Never log the full token — treat like a password.
 */
export function generateWebhookToken(): string {
    const raw = randomBytes(TOKEN_BYTES)
        .toString('base64')
        .replace(/\+/g, '-')   // base64url: replace + → -
        .replace(/\//g, '_')   // base64url: replace / → _
        .replace(/=/g, '');    // base64url: strip padding

    return `${TOKEN_PREFIX}${raw}`;
}

/**
 * Returns a safely masked token for logging (never log full token).
 * Example: wh_tok_aB3cD4eF...••••••••
 */
export function maskToken(token: string): string {
    if (token.length <= 16) return '••••••••';
    return `${token.slice(0, 16)}…••••••••`;
}
