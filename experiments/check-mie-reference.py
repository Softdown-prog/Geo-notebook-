"""Optional independent validation, not a Geo Notebook runtime dependency.

Uses installed SciPy spherical Bessel functions and NumPy Legendre polynomial
derivatives, not the JavaScript recurrences. No package installation required
by the main test suite. Run after terrain-hydrology-report.mjs.
"""
import json
import math
from pathlib import Path
import numpy as np
import scipy
from scipy.special import spherical_jn, spherical_yn
from numpy.polynomial.legendre import Legendre, leggauss

root = Path(__file__).resolve().parent.parent
cases = json.loads((root / "docs/terrain-hydrology-report.json").read_text())["mieReferenceCases"]
nodes, weights = leggauss(100)

def reference(raw):
    r = raw["radiusNm"]
    x = 2 * math.pi * r / raw["wavelengthsNm"][0]
    m = raw["relativeIndex"]
    n = np.arange(1, math.ceil(x + 4 * x**(1/3) + 2) + 19)
    def riccati(z, bessel):
        v = bessel(n, z)
        return z*v, v + z*bessel(n, z, derivative=True)
    p, dp = riccati(x, spherical_jn)
    y, dy = riccati(x, spherical_yn)
    s, ds = riccati(m*x, spherical_jn)
    xi, dxi = p+1j*y, dp+1j*dy
    a = (m*s*dp-p*ds)/(m*s*dxi-xi*ds)
    b = (s*dp-m*p*ds)/(s*dxi-m*xi*ds)
    sca = float(2/x**2*np.sum((2*n+1)*(abs(a)**2+abs(b)**2)))
    ext = float(2/x**2*np.sum((2*n+1)*np.real(a+b)))
    def phase(mu):
        amp1 = np.zeros(len(mu), dtype=complex)
        amp2 = np.zeros(len(mu), dtype=complex)
        for i,k in enumerate(n):
            d = Legendre.basis(int(k)).deriv()
            pi = d(mu)
            tau = mu*pi-(1-mu*mu)*d.deriv()(mu)
            factor = (2*k+1)/(k*(k+1))
            amp1 += factor*(a[i]*pi+b[i]*tau)
            amp2 += factor*(a[i]*tau+b[i]*pi)
        return (abs(amp1)**2+abs(amp2)**2)/(2*math.pi*x*x*sca)
    f = phase(nodes)
    return sca, ext, float(2*math.pi*np.dot(weights*f,nodes)), float(2*math.pi*np.dot(weights,f)), phase(np.array(raw["cosTheta"]))

maxima = {"scaRelative":0., "extRelative":0., "gAbsolute":0., "phaseAbsolute":0., "phaseRelative":0., "normalizationAbsolute":0.}
for case in cases:
    result = case["result"]
    sca, ext, g, norm, phase = reference(case["input"])
    expected_phase = np.array([p["phasePerSteradian"] for p in result["phaseSamples"]])
    maxima["scaRelative"] = max(maxima["scaRelative"],abs(result["scatteringEfficiency"]/sca-1))
    maxima["extRelative"] = max(maxima["extRelative"],abs(result["extinctionEfficiency"]/ext-1))
    maxima["gAbsolute"] = max(maxima["gAbsolute"],abs(result["asymmetry"]-g))
    maxima["normalizationAbsolute"] = max(maxima["normalizationAbsolute"],abs(norm-1))
    maxima["phaseAbsolute"] = max(maxima["phaseAbsolute"],float(max(abs(phase-expected_phase))))
    maxima["phaseRelative"] = max(maxima["phaseRelative"],float(max(abs(phase-expected_phase)/np.maximum(abs(phase),1e-12))))
assert maxima["scaRelative"] < 1e-8 and maxima["extRelative"] < 1e-8
assert maxima["gAbsolute"] < 1e-8 and maxima["normalizationAbsolute"] < 1e-8
assert maxima["phaseAbsolute"] < 1e-8 and maxima["phaseRelative"] < 1e-7
report = {"schema":"geo-notebook-mie-independent-v1","cases":len(cases),"angleSamples":sum(len(c["input"]["cosTheta"]) for c in cases),"scipy":scipy.__version__,"numpy":np.__version__,"maxErrors":maxima,"passed":True,"reference":"SciPy spherical_jn/yn; direct complex coefficients; Legendre derivatives and Gauss-Legendre quadrature"}
(root / "docs/mie-independent-report.json").write_text(json.dumps(report, indent=2)+"\n")
print(json.dumps(report, indent=2))
