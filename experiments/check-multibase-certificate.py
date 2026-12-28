#!/usr/bin/env python3
"""Independent Geo Notebook checker: sparse decimal carry + Fraction.
No gigantic power is expanded, and no JS module is used.
"""
import json
import math
import re
import sys
from collections import defaultdict
from fractions import Fraction as F

FORMAT = "geo-notebook-multibase-certificate"
MAX_LINE = 262144
MAX_EXP = 10**12
MAX_COEFF_DIGITS = 50000
if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(60000)
NAT = re.compile(r"(?:0|[1-9][0-9]{0,127})\Z")
POS = re.compile(r"[1-9][0-9]{0,127}\Z")
COUNT = re.compile(r"[1-9][0-9]{0,31}\Z")

def fail(reason):
    return {"valid":False,"diagnostic":reason}

def bounded(x,lo,hi):
    return type(x) is int and lo<=x<=hi

def rows(v):
    return (type(v) is list and len(v)<=128 and all(
        type(t) is dict and set(t)=={"mantissa","exponent","offset","count"}
        and type(t["mantissa"]) is str and POS.fullmatch(t["mantissa"])
        and bounded(t["exponent"],0,MAX_EXP)
        and type(t["offset"]) is str and NAT.fullmatch(t["offset"])
        and type(t["count"]) is str and COUNT.fullmatch(t["count"]) for t in v))

def sparse_sign(poly):
    """Independent exact sign by common denominator and ascending decimal carry.
    Carry only the integer quotient to the next exponent. The discarded
    nonnegative remainder stays below a single unit of the new scale.
    """
    active=sorted((e,v) for e,v in poly.items() if v)
    if not active:return 0
    if all(v>0 for _,v in active):return 1
    if all(v<0 for _,v in active):return -1
    denominator=1
    for _,v in active:
        denominator=math.lcm(denominator,v.denominator)
        if denominator.bit_length()>166000:raise ArithmeticError("checker_budget")
    e,c=active[0]
    carry=c.numerator*(denominator//c.denominator)
    residue=False
    for exponent,c in active[1:]:
        gap=exponent-e
        if gap>=len(str(abs(carry))):
            quotient=-1 if carry<0 else 0
            residue=residue or carry!=0
        else:
            quotient,remainder=divmod(carry,10**gap)
            residue=residue or remainder!=0
        carry=quotient+c.numerator*(denominator//c.denominator)
        e=exponent
    return -1 if carry<0 else 1 if carry>0 or residue else 0

def normalize_ratio(offset,mantissa,E):
    ratio=F(offset,mantissa)
    k=len(str(ratio.numerator))-len(str(ratio.denominator))
    if ratio<(F(10**k) if k>=0 else F(1,10**(-k))):k-=1
    t=ratio/(F(10**k) if k>=0 else F(1,10**(-k)))
    return t,k-E

def class_members(values):
    reps=[1]
    result={}
    for n in sorted(set(values)):
        for rep in reps:
            r=math.isqrt(n*rep)
            if r*r==n*rep:
                result[n]=(rep,F(r,rep));break
        else:
            reps.append(n);result[n]=(n,F(1))
    return result

def coefficient(j):
    if j==0:return F(1)
    n=j-1
    return F(2*(-1)**n*(math.comb(2*n,n)//(n+1)),4**j)

def build(args,p):
    terms=[]
    for side,s in (("left",1),("right",-1)):
        for v in args[side]:
            a,e,o,c=int(v["mantissa"]),v["exponent"],int(v["offset"]),s*int(v["count"])
            if len(v["mantissa"])+e<=256:
                terms.append((a*10**e+o,c,0,None))
            else:
                terms.append((a*(10 if e%2 else 1),c,e//2,normalize_ratio(o,a,e) if o else None))
    members=class_members(n for n,_,_,_ in terms)
    center=defaultdict(lambda:defaultdict(F))
    groups=defaultdict(lambda:defaultdict(F))
    for n,c,shift,relative in terms:
        rep,scale=members[n]
        if relative is None:center[rep][shift]+=c*scale
        else:
            t,v=relative
            groups[(rep,t,v)][shift]+=c*scale
    corrections=[]
    for (rep,t,v),amp in groups.items():
        s=sparse_sign(amp)
        if not s:continue
        for j in range(p+1):
            factor=coefficient(j)*t**j
            for e,w in amp.items():center[rep][e+j*v]+=w*factor
        correction=coefficient(p+1)*t**(p+1)
        corrections.append((rep,amp,correction,(p+1)*v,s*correction>0))
    lower=defaultdict(lambda:defaultdict(F),{rep:defaultdict(F,pol) for rep,pol in center.items()})
    upper=defaultdict(lambda:defaultdict(F),{rep:defaultdict(F,pol) for rep,pol in center.items()})
    for rep,amp,factor,shift,positive in corrections:
        bound=upper if positive else lower
        for e,w in amp.items():bound[rep][e+shift]+=w*factor
    return lower,upper

def bound_sign(poly,upper,bits,endpoint=None):
    entries=[]
    for rep,terms in poly.items():
        s=sparse_sign(terms)
        if s:entries.append((rep,terms,s))
    if not entries:return 0
    if endpoint is None and all(s>0 for _,_,s in entries):return 1
    if endpoint is None and all(s<0 for _,_,s in entries):return -1
    total=defaultdict(F)
    for rep,terms,s in entries:
        n=rep<<(2*bits)
        floor=math.isqrt(n)
        ceil=floor if floor*floor==n else floor+1
        c=F(ceil if upper==(s>0) else floor,1<<bits)
        for e,r in terms.items():total[e]+=c*r
    if endpoint is not None:endpoint.update(total)
    return sparse_sign(total)

def proves_decade(poly,sign,e):
    # Check each adjacent decimal threshold directly by ascending carry.
    delta=defaultdict(F,{k:sign*v for k,v in poly.items()})
    delta[e]-=1
    if sparse_sign(delta)<0:return False
    delta[e]+=1
    delta[e+1]-=1
    return sparse_sign(delta)<0

def magnitude_ok(m,s,low,high):
    if not s:return m is None
    if type(m) is not dict or set(m)!={"lowerPower10","upperPower10Exclusive","order"}:return False
    a,u=m["lowerPower10"],m["upperPower10Exclusive"]
    if not bounded(a,-10**15,10**15) or not bounded(u,a+1,10**15):return False
    if u==a+1:
        if not bounded(m["order"],a,a):return False
    elif m["order"] is not None:return False
    if s<0:low,high=high,low
    return proves_decade(low,s,a) and proves_decade(high,s,u-1)

def check(cert):
    try:
        fields={"format","version","args","method","degree","sign","lowerBoundSign","upperBoundSign"}
        v2=type(cert) is dict and cert.get("version")==2
        if v2:fields.add("magnitude")
        if (type(cert) is not dict or set(cert)!=fields or cert["format"]!=FORMAT
                or not bounded(cert["version"],1,2) or cert["method"]!="sparse-directed-taylor"):
            return fail("invalid_format")
        a=cert["args"]
        if (type(a) is not dict or set(a)!={"left","right","maxDegree","maxBits"}
                or not rows(a["left"]) or not rows(a["right"])
                or not bounded(a["maxDegree"],0,64) or not bounded(a["maxBits"],1,4096)
                or not bounded(cert["degree"],0,a["maxDegree"])
                or not all(bounded(cert[f],-1,1) for f in ("sign","lowerBoundSign","upperBoundSign"))):
            return fail("invalid_arguments")
        lower,upper=build(a,cert["degree"])
        low,high=({}, {}) if v2 else (None,None)
        L=bound_sign(lower,False,a["maxBits"],low)
        U=bound_sign(upper,True,a["maxBits"],high)
        expected=1 if L>0 else -1 if U<0 else 0 if L==U==0 else None
        if (L!=cert["lowerBoundSign"] or U!=cert["upperBoundSign"] or expected is None
                or expected!=cert["sign"]):
            return fail("sign_or_bound_mismatch")
        if v2 and not magnitude_ok(cert["magnitude"],expected,low,high):
            return fail("magnitude_mismatch")
        return {"valid":True,"diagnostic":"ok","sign":expected}
    except (TypeError,ValueError,KeyError,ArithmeticError,OverflowError):
        return fail("malformed_or_checker_budget")
def main():
    def unique(pairs):
        out={}
        for key,value in pairs:
            if key in out:raise ValueError("duplicate key")
            out[key]=value
        return out
    for line in sys.stdin.buffer:
        if len(line)>MAX_LINE:verdict=fail("certificate_too_large")
        else:
            try:verdict=check(json.loads(line,object_pairs_hook=unique))
            except (ValueError,UnicodeError,RecursionError):verdict=fail("invalid_json")
        print(json.dumps(verdict),flush=True)
if __name__=="__main__":main()
