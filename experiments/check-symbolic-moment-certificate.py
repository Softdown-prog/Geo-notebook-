#!/usr/bin/env python3
"""Independent checker of compact power-of-ten moment certificates.
Python stdlib only; never expands the common 10**baseExponent.
"""
import json
import math
import re
import sys
from collections import Counter

FORMAT = "geo-notebook-symbolic-moment-certificate"
OFFSET = re.compile(r"(?:0|[1-9][0-9]{0,127})\Z")
COUNT = re.compile(r"[1-9][0-9]{0,31}\Z")
MAX_LINE = 262144
if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(12000)

def fail(reason):
    return {"valid": False, "diagnostic": reason}

def integer(v, lo, hi):
    return type(v) is int and lo <= v <= hi

def rows(v):
    return (type(v) is list and len(v) <= 128
            and all(type(r) is dict and set(r) == {"offset", "count"}
                    and type(r["offset"]) is str and OFFSET.fullmatch(r["offset"])
                    and type(r["count"]) is str and COUNT.fullmatch(r["count"])
                    for r in v))

def coefficient(k):
    if k == 0:
        return 1
    n = k-1
    return 2*(-1)**n*(math.comb(2*n,n)//(n+1))

def strictly_above(a, e, b):
    # Independent comparison: a*10**e>b iff a>floor(b/10**e).
    # Obtain the quotient by dropping decimal digits, never expanding 10**e.
    if e >= len(str(b)):
        return a > 0
    quotient = int(str(b)[:-e]) if e else b
    return a > quotient

def at_least(a, e, b):
    if strictly_above(a, e, b):
        return True
    if e >= len(str(b)):
        return b == 0
    digits = str(b)
    quotient = int(digits[:-e]) if e else b
    return a == quotient and (not e or set(digits[-e:]) <= {"0"})

def floor_log(n, d):
    # Powers here have at most the size of the small offset moment; not E.
    k = len(str(n))-len(str(d))
    below = n < d*10**k if k >= 0 else n*10**(-k) < d
    return k-int(below)

def magnitude(E,k,A,lo,hi):
    if not at_least(4*abs(A),E,2*max(abs(lo),abs(hi))):
        return None
    p,odd = divmod(E*(1-2*k),2)
    d = 2*4**k
    return {"lowerPower10":p+floor_log(abs(A)*(3 if odd else 1),d),
            "upperPower10Exclusive":p+floor_log(3*abs(A)*(4 if odd else 1),d)+1}

def check(cert):
    try:
        if type(cert) is not dict or cert.get("format") != FORMAT or not integer(cert.get("version"),1,1):
            return fail("invalid_format")
        args = cert.get("args")
        if (type(args) is not dict or set(args) != {"baseExponent","left","right","maxDegree"}
                or not integer(args["baseExponent"],0,1000000) or not integer(args["maxDegree"],0,64)
                or not rows(args["left"]) or not rows(args["right"])):
            return fail("invalid_arguments")
        sign = cert.get("sign")
        if not integer(sign,-1,1):
            return fail("invalid_sign")
        counts = Counter()
        for side,s in (("left",1),("right",-1)):
            for row in args[side]:
                counts[int(row["offset"])] += s*int(row["count"])
        terms = [(x,c) for x,c in counts.items() if c]
        common = {"format","version","args","method","sign"}
        if cert["method"] == "cancel-identical":
            if terms or sign != 0 or set(cert) != common:
                return fail("false_identity")
        elif cert["method"] == "leading-moment-power-of-ten":
            if not terms or set(cert) != common | {"firstNonzeroOrder","firstNonzeroMoment",
                  "coefficientNumerator","centerCoefficient","lowerCorrection","upperCorrection",
                  "minimumExponent","magnitude"}:
                return fail("invalid_envelope")
            k = cert["firstNonzeroOrder"]
            if not integer(k,0,args["maxDegree"]):
                return fail("invalid_order")
            moments = [sum(c*x**j for x,c in terms) for j in range(k+1)]
            if any(moments[:-1]) or not moments[-1]:
                return fail("false_leading_moment")
            M = moments[-1]
            ck = coefficient(k)
            A = ck*M
            # Derive signed lower and upper individual remainder corrections.
            pieces = [coefficient(k+1)*c*x**(k+1) for x,c in terms]
            lo = sum(min(0,v) for v in pieces)
            hi = sum(max(0,v) for v in pieces)
            expected_sign = 1 if A>0 else -1
            fields = {"firstNonzeroMoment":M,"coefficientNumerator":ck,
                      "centerCoefficient":4*A,"lowerCorrection":lo,"upperCorrection":hi}
            if any(cert[f] != str(v) for f,v in fields.items()):
                return fail("bounds_mismatch")
            adverse = -lo if A>0 else hi
            threshold = cert["minimumExponent"]
            if (not integer(threshold,0,12000) or not strictly_above(4*abs(A),threshold,adverse)
                    or threshold > 0 and strictly_above(4*abs(A),threshold-1,adverse)):
                return fail("false_threshold")
            if sign != expected_sign or args["baseExponent"] < threshold:
                return fail("sign_not_proven")
            derived = magnitude(args["baseExponent"],k,A,lo,hi)
            supplied = cert["magnitude"]
            if derived is None:
                if supplied is not None:
                    return fail("magnitude_mismatch")
            elif (type(supplied) is not dict or set(supplied) != set(derived)
                  or any(type(supplied[f]) is not int or supplied[f] != v for f,v in derived.items())):
                return fail("magnitude_mismatch")
        else:
            return fail("unknown_method")
        return {"valid":True,"diagnostic":"ok","sign":sign}
    except (TypeError, ValueError, KeyError, ArithmeticError, OverflowError):
        return fail("malformed_certificate")

def main():
    def unique(pairs):
        out = {}
        for key,value in pairs:
            if key in out:
                raise ValueError("duplicate key")
            out[key] = value
        return out
    for line in sys.stdin.buffer:
        if len(line)>MAX_LINE:
            verdict=fail("certificate_too_large")
        else:
            try:
                verdict=check(json.loads(line,object_pairs_hook=unique))
            except (ValueError,UnicodeError,RecursionError):
                verdict=fail("invalid_json")
        print(json.dumps(verdict),flush=True)

if __name__=="__main__":
    main()
