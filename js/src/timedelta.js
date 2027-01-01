// Copyright 2026 Softwell S.r.l. - Licensed under Apache License 2.0
/**
 * TimeDelta: the value of the TD suffix (Time Delta / Interval).
 *
 * A TimeDelta has three independent signed integer components: months, days
 * and microseconds. No component is converted into another one: one month is
 * not 30 days, and one day is not 24 hours.
 */

const COMPONENT_MIN = -(2n ** 63n);
const COMPONENT_MAX = 2n ** 63n - 1n;

// The canonical text of one component. No "+", no "-0", no leading zero, no
// space. A signed 64-bit integer has 19 digits at most.
const COMPONENT_PATTERN = /^(?:0|-?[1-9][0-9]{0,18})$/;

/**
 * Return value as a BigInt if it is an integer in the signed 64-bit range.
 *
 * A Number is accepted only when it is a safe integer: above 2^53 - 1 it can
 * already be a rounded value.
 *
 * @param {string} name
 * @param {bigint|number} value
 * @returns {bigint}
 */
function _checkComponent(name, value) {
    if (typeof value !== 'bigint' && !Number.isSafeInteger(value)) {
        throw new TypeError(`TimeDelta ${name} must be a BigInt or a safe integer`);
    }
    const component = BigInt(value);
    if (component < COMPONENT_MIN || component > COMPONENT_MAX) {
        throw new RangeError(`TimeDelta ${name} is out of the signed 64-bit range: ${component}`);
    }
    return component;
}

/**
 * An immutable interval of months, days and microseconds.
 *
 * The components are BigInt: a Number cannot hold every 64-bit integer.
 * They are own enumerable properties, so JSON.stringify throws on them and
 * never drops them silently.
 */
class TimeDelta {
    /**
     * @param {bigint|number} [months=0]
     * @param {bigint|number} [days=0]
     * @param {bigint|number} [microseconds=0]
     * @throws {TypeError} if a component is not a BigInt or a safe integer
     * @throws {RangeError} if a component is out of the signed 64-bit range
     */
    constructor(months = 0, days = 0, microseconds = 0) {
        this.months = _checkComponent('months', months);
        this.days = _checkComponent('days', days);
        this.microseconds = _checkComponent('microseconds', microseconds);
        Object.freeze(this);
    }

    /**
     * True when other is a TimeDelta with the same three components.
     * @param {any} other
     * @returns {boolean}
     */
    equals(other) {
        return other instanceof TimeDelta &&
            this.months === other.months &&
            this.days === other.days &&
            this.microseconds === other.microseconds;
    }

    /** The TD payload: "months,days,microseconds". */
    toString() {
        return `${this.months},${this.days},${this.microseconds}`;
    }
}

/**
 * Read a TD payload. Only the canonical text is accepted.
 *
 * @param {string} s
 * @returns {TimeDelta}
 * @throws {Error} if the text is not canonical
 * @throws {RangeError} if a component is out of the signed 64-bit range
 */
function parseTimedelta(s) {
    const parts = s.split(',');
    if (parts.length !== 3 || !parts.every(part => COMPONENT_PATTERN.test(part))) {
        throw new Error(`TD payload is not canonical 'months,days,microseconds': '${s}'`);
    }
    const [months, days, microseconds] = parts;
    return new TimeDelta(BigInt(months), BigInt(days), BigInt(microseconds));
}

export { TimeDelta, parseTimedelta };
