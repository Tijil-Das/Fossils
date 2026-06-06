const crypto = require('crypto');

/**
 * Generates an unbiased random integer between 1 and x (inclusive).
 * Uses Node's cryptographically secure random generator to avoid modulo bias.
 *
 * @param {number} x - The maximum value (inclusive)
 * @returns {number} A random integer between 1 and x
 */
function generateRandomInt(x = 5) {
    if (x <= 1) return 1;
    // crypto.randomInt(min, max) returns an integer n such that min <= n < max
    return crypto.randomInt(1, x + 1);
}

module.exports = { generateRandomInt };
