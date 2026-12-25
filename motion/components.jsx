import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, LoaderCircle, X } from "lucide-react";
import { durations, easings } from "./tokens.js";
import { fadeIn, fadeUp, modalPop, staggerContainer } from "./variants.js";
import { useCountUp, useInViewMotion, useReducedMotionSafe } from "./hooks.js";

export function AnimatedNumber({ value, decimals = 0, className = "", as: Tag = "span" }) {
  const display = useCountUp(String(value ?? ""), decimals);
  return <Tag className={className}>{display}</Tag>;
}

export function Skeleton({ className = "", width, height }) {
  return <span className={`motion-skeleton ${className}`} style={{ width, height }} aria-hidden="true" />;
}

export function Reveal({ children, className = "", stagger = false, delay = 0 }) {
  const ref = useRef(null);
  const inView = useInViewMotion(ref);
  const reduced = useReducedMotionSafe();
  return (
    <motion.div
      ref={ref}
      className={className}
      variants={stagger ? staggerContainer : fadeUp}
      initial={reduced ? "visible" : "hidden"}
      animate={inView ? "visible" : "hidden"}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

export function PageTransition({ pageKey, children, className = "" }) {
  const reduced = useReducedMotionSafe();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={pageKey}
        className={className}
        variants={fadeUp}
        initial={reduced ? "visible" : "hidden"}
        animate="visible"
        exit={reduced ? "visible" : "hidden"}
        transition={{ duration: durations.base, ease: easings.easeOut }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

export function TxStatusBanner({ status = "idle", text, hash, onRetry }) {
  if (!status || status === "idle") return null;
  const isPending = status === "pending";
  const isSuccess = status === "success";
  const isError = status === "error";
  return (
    <motion.div
      className={`tx-status-banner ${status}`}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      role={isError ? "alert" : "status"}
    >
      <span className="tx-status-icon">
        {isPending && <LoaderCircle className="spin" size={16} />}
        {isSuccess && <Check size={16} />}
        {isError && <X size={16} />}
      </span>
      <span className="tx-status-copy"><strong>{text}</strong>{hash && <code>{hash}</code>}</span>
      {isError && onRetry && <button className="secondary-button" onClick={onRetry}>Retry</button>}
      {isSuccess && hash && <button className="text-button" onClick={() => navigator.clipboard?.writeText(hash)}>Copy</button>}
    </motion.div>
  );
}

export function Ripple({ children, className = "", disabled = false, ...props }) {
  const [ripples, setRipples] = useState([]);
  const timeoutRef = useRef(null);
  useEffect(() => () => window.clearTimeout(timeoutRef.current), []);

  const onPointerDown = (event) => {
    if (disabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ripple = {
      id: `${Date.now()}-${Math.random()}`,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
    setRipples((items) => [...items, ripple]);
    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setRipples([]), 550);
  };

  return (
    <motion.button
      className={`motion-ripple ${className}`}
      disabled={disabled}
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      onPointerDown={onPointerDown}
      {...props}
    >
      {children}
      <AnimatePresence>
        {ripples.map((ripple) => (
          <motion.span
            key={ripple.id}
            className="ripple-dot"
            style={{ left: ripple.x, top: ripple.y }}
            initial={{ opacity: 0.28, scale: 0 }}
            animate={{ opacity: 0, scale: 4 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: easings.easeOut }}
          />
        ))}
      </AnimatePresence>
    </motion.button>
  );
}
