import { useEffect, useRef, useState } from "react";
import { useReducedMotion, useInView as useFramerInView } from "framer-motion";

export function useReducedMotionSafe() {
  const reduced = useReducedMotion();
  return Boolean(reduced);
}

export function useCountUp(value, decimals = 0) {
  const reduced = useReducedMotionSafe();
  const [display, setDisplay] = useState(value);
  const previousValue = useRef(value);

  useEffect(() => {
    if (reduced || previousValue.current === value) {
      setDisplay(value);
      previousValue.current = value;
      return undefined;
    }
    const rawText = String(value).replace(/,/g, "").trim();
    const match = /^(-?\d*)(?:\.(\d*))?$/.exec(rawText);
    if (!match) {
      setDisplay(value);
      previousValue.current = value;
      return undefined;
    }
    const scale = 10n ** BigInt(Math.max(0, decimals));
    const parseFixed = (text) => {
      const parsed = /^(-?\d*)(?:\.(\d*))?$/.exec(text.replace(/,/g, "").trim());
      if (!parsed) return null;
      const negative = parsed[1].startsWith("-");
      const whole = (parsed[1].replace("-", "") || "0");
      const fraction = (parsed[2] || "").slice(0, decimals).padEnd(decimals, "0");
      const result = BigInt(whole) * scale + (fraction ? BigInt(fraction) : 0n);
      return negative ? -result : result;
    };
    const target = parseFixed(rawText);
    const safeStart = parseFixed(String(previousValue.current)) ?? target;
    if (target === null) {
      setDisplay(value);
      previousValue.current = value;
      return undefined;
    }
    const formatFixed = (integer) => {
      const negative = integer < 0n;
      const absolute = negative ? -integer : integer;
      if (decimals === 0) return `${negative ? "-" : ""}${absolute.toString()}`;
      const divisor = 10n ** BigInt(decimals);
      const whole = absolute / divisor;
      const fraction = (absolute % divisor).toString().padStart(decimals, "0");
      return `${negative ? "-" : ""}${whole}.${fraction}`;
    };
    const duration = 420;
    const started = performance.now();
    let frame;
    const tick = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      if (progress < 1) {
        const next = safeStart + ((target - safeStart) * BigInt(Math.round(eased * 10_000)) / 10_000n);
        setDisplay(formatFixed(next));
        frame = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
        previousValue.current = value;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, decimals, reduced]);

  useEffect(() => {
    if (!reduced) previousValue.current = value;
  }, []);

  return display;
}

export function useInViewMotion(ref, options = {}) {
  return useFramerInView(ref, { once: true, amount: 0.2, ...options });
}

export function useInView(ref, options = {}) {
  return useInViewMotion(ref, options);
}

export function usePrevious(value) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref.current;
}
