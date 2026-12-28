#!/usr/bin/env python3
"""Independent verifier for Geo Notebook moment certificates (Python stdlib).
No imports of the generator, Geo Notebook, or a numerical root function.
Checks a termwise rational Taylor bracket, not the JS integer recurrence.
"""
import json
import re
import sys
from collections import Counter
from fractions import Fraction

FORMAT = "geo-notebook-moment-certificate"
RADICAND = re.compile(r"(?:0|[1-9][0-9]{0,127})\Z", re.ASCII)
INTEGER = re.compile(r"(?:0|-?[1-9][0-9]{0,4499})\Z", re.ASCII)
MAX_LINE = 131072
if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(5000)


def fail(reason):
    return {"valid": False, "diagnostic": reason}


def valid_list(values):
    return (type(values) is list and len(values) <= 64
            and all(type(v) is str and RADICAND.fullmatch(v) for v in values))


def check(cert):
    """Return a verdict; a valid result binds the original args and sign."""
    try:
        if type(cert) is not dict or cert.get("format") != FORMAT:
            return fail("invalid_format")
        if type(cert.get("version")) is not int or cert["version"] != 1:
            return fail("invalid_version")
        args = cert.get("args")
        if (type(args) is not dict or set(args) != {"left", "right"}
                or not valid_list(args["left"]) or not valid_list(args["right"])):
            return fail("invalid_arguments")
        sign = cert.get("sign")
        if type(sign) is not int or sign not in (-1, 0, 1):
            return fail("invalid_sign")
        counts = Counter(int(x) for x in args["left"] if x != "0")
        counts.subtract(int(x) for x in args["right"] if x != "0")
        terms = [(n, c) for n, c in counts.items() if c]
        common = {"format", "version", "method", "args", "sign"}
        if cert.get("method") == "cancel-identical":
            if set(cert) != common or terms or sign != 0:
                return fail("false_identity")
        elif cert.get("method") == "directed-taylor":
            if set(cert) != common | {"base", "degree", "firstNonzeroOrder",
                                      "lower", "upper", "denominator"} or not terms:
                return fail("invalid_envelope")
            p = cert["degree"]
            if type(p) is not int or not 0 <= p <= 32:
                return fail("invalid_degree")
            base = min(n for n, _ in terms)
            if cert["base"] != str(base):
                return fail("invalid_base")
            for field in ("lower", "upper", "denominator"):
                if type(cert[field]) is not str or not INTEGER.fullmatch(cert[field]):
                    return fail("invalid_integer")
            # Direct binomial coefficients from the generalized binomial formula.
            coeff = [Fraction(1)]
            for j in range(1, p + 2):
                coeff.append(coeff[-1] * Fraction(3 - 2*j, 2*j))
            lo = Fraction(0)
            hi = Fraction(0)
            for n, count in terms:
                x = Fraction(n - base, base)
                t = sum((coeff[j] * x**j for j in range(p + 1)), Fraction(0))
                a, b = count*t, count*(t + coeff[p+1]*x**(p+1))
                lo += min(a, b)
                hi += max(a, b)
            denom = (4*base)**(p+1)
            if int(cert["denominator"]) != denom:
                return fail("invalid_denominator")
            if Fraction(int(cert["lower"]), denom) != lo or Fraction(int(cert["upper"]), denom) != hi:
                return fail("bounds_mismatch")
            first = next((j for j in range(p+1)
                          if sum(c*(n-base)**j for n, c in terms) != 0), None)
            if type(cert["firstNonzeroOrder"]) is not int or cert["firstNonzeroOrder"] != first:
                return fail("moment_mismatch")
            derived = 1 if lo > 0 else -1 if hi < 0 else None
            if derived is None or derived != sign:
                return fail("sign_not_proven")
        else:
            return fail("unknown_method")
        return {"valid": True, "diagnostic": "ok", "sign": sign}
    except (TypeError, ValueError, KeyError, ArithmeticError, OverflowError):
        return fail("malformed_certificate")


def main():
    # JSON Lines: one certificate per line, one verdict per line. This
    # deliberately imposes a wire-size limit independently of the generator.
    for line in sys.stdin.buffer:
        if len(line) > MAX_LINE:
            print(json.dumps(fail("certificate_too_large")))
            continue
        try:
            def unique_object(pairs):
                result = {}
                for key, value in pairs:
                    if key in result:
                        raise ValueError("duplicate key")
                    result[key] = value
                return result
            cert = json.loads(line, object_pairs_hook=unique_object)
            print(json.dumps(check(cert)))
        except (ValueError, UnicodeError, RecursionError):
            print(json.dumps(fail("invalid_json")))


if __name__ == "__main__":
    main()
