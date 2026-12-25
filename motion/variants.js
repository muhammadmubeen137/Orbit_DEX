import { durations, easings, stagger } from "./tokens.js";

export const fadeIn = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: durations.base, ease: easings.easeOut } }
};

export const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { duration: durations.base, ease: easings.easeOut } }
};

export const scaleIn = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: { duration: durations.base, ease: easings.easeOut } }
};

export const slideInRight = {
  hidden: { opacity: 0, x: 24 },
  visible: { opacity: 1, x: 0, transition: { duration: durations.base, ease: easings.easeOut } }
};

export const staggerContainer = {
  hidden: {},
  visible: { transition: { staggerChildren: stagger.base } }
};

export const listItem = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: durations.fast, ease: easings.easeOut } }
};

export const modalPop = {
  hidden: { opacity: 0, y: 18, scale: 0.96 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 300, damping: 26 } },
  exit: { opacity: 0, y: 10, scale: 0.98, transition: { duration: durations.fast } }
};

export const tabContent = {
  hidden: { opacity: 0, x: 10 },
  visible: { opacity: 1, x: 0, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { opacity: 0, x: -8, transition: { duration: durations.fast } }
};
